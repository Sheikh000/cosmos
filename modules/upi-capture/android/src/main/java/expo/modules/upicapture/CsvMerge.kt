package expo.modules.upicapture

import java.time.Instant
import java.util.Locale

internal data class CsvPreview(val added: Int, val duplicates: Int,
  val profiles: Int, val matches: Int, val ambiguous: Int, val groups: Int, val events: Int)

internal class CsvMerge(private val dao: LedgerDao, private val apply: Boolean) {
  private val entries = dao.importIndex()
  private val ids = entries.mapNotNull { entry -> entry.portableId?.let { it to entry } }.toMap().toMutableMap()
  private val references = entries.filter { it.reference != null }
    .groupBy(::referenceKey).mapValues { it.value.toMutableList() }.toMutableMap()
  private val fingerprints = entries.groupBy(::fingerprint)
  private val aliases = dao.csvSources().associate { it.key to it.entryId }.toMutableMap()
  private val occurrences = mutableMapOf<String, Int>()
  private val consumed = mutableSetOf<Long>()
  private val categories = dao.categories().associateBy { normalized(it.name) }.toMutableMap()
  private val types = dao.types().associateBy { normalized(it.name) }.toMutableMap()

  fun merge(input: CsvInput): CsvPreview {
    val local = dao.friends().associateBy { it.friendId }
    val incoming = input.friends.filter { it.friendId !in local }
    val people = (local + incoming.associateBy { it.friendId }).toMutableMap()
    // Validate the effective graph before writing any rows, including missing parents and cycles.
    val checked = mutableSetOf<String>()
    for (person in incoming) {
      var id: String? = person.friendId
      val chain = mutableSetOf<String>()
      while (id != null && id !in checked) {
        require(chain.add(id)) { "Circular friend links in CSV." }
        id = requireNotNull(people[id]) { "Missing linked friend in CSV." }.parentId
      }
      checked.addAll(chain)
    }
    val saved = dao.paymentMatches().map { it.identifier }.toSet()
    val matches = input.matches.filter { it.identifier !in saved }
    require(matches.all { it.friendId in people }) { "Missing friend for a UPI match." }
    if (apply) {
      incoming.forEach { require(dao.insertFriend(it) != -1L) }
      matches.forEach(dao::rememberMatch)
    }
    val names = people.values.groupBy { personKey(it.name) }.toMutableMap()
    fun legacy(name: String): String {
      val key = personKey(name)
      return names.getOrPut(key) {
        val friend = Friend(java.util.UUID.randomUUID().toString(), name)
        people[friend.friendId] = friend
        if (apply) require(dao.insertFriend(friend) != -1L)
        listOf(friend)
      }.single().friendId
    }
    var added = 0
    var duplicates = 0
    var ambiguous = 0
    for (row in input.rows) {
      val raw = row.entry
      val shares = raw.shares()
      val loan = raw.classification in setOf("lent", "owed")
      val name = if (loan) raw.personName ?: raw.visibleMerchant else null
      val unresolved = shares.filter { it.friendId == null }.map { it.name } + listOfNotNull(name?.takeIf { raw.personId == null })
      if ((loan && name.isNullOrBlank()) || (raw.personId != null && raw.personId !in people) ||
          shares.any { it.friendId != null && it.friendId !in people } ||
          unresolved.any { names[personKey(it)].orEmpty().size > 1 }) {
        ambiguous++
        continue
      }
      val entry = raw
      val key = aliasKey(row)
      if (aliases.containsKey(key)) {
        consumed += aliases.getValue(key)
        duplicates++
        continue
      }
      val match = entry.portableId?.let(ids::get) ?: matchReference(entry)
        ?: if (row.hasPortableId) null else fingerprints[fingerprint(entry)].orEmpty().firstOrNull { it.id !in consumed }
      if (match != null) {
        consumed += match.id
        recordAlias(key, match.id)
        duplicates++
        continue
      }
      val linked = entry.copy(
        personId = entry.personId ?: name?.let(::legacy),
        shareIds = entry.shareIds ?: shares.takeIf { it.isNotEmpty() }?.joinToString(",") { legacy(it.name) },
      )
      val inserted = if (apply) {
        val ready = linked.copy(categoryId = categoryId(row.category), customTypeId = typeId(row.typeName, entry.classification))
        ready.copy(id = dao.insert(ready))
      } else {
        linked.copy(id = -(added + 1).toLong())
      }
      if (apply && row.upi) dao.insertSource(SourceEvent("paste:csv:" + inserted.portableId, inserted.id))
      inserted.portableId?.let { ids[it] = inserted }
      if (inserted.reference != null) references.getOrPut(referenceKey(inserted), ::mutableListOf).add(inserted)
      recordAlias(key, inserted.id)
      added++
    }
    val groups = dao.expenseGroups().associateBy { it.groupId }.toMutableMap()
    var groupCount = 0
    for (group in input.groups) {
      group.validate(people.keys)
      val existing = groups[group.groupId]
      if (existing != null) {
        val members = (existing.memberIds.split(',') + group.memberIds.split(',')).distinct()
        if (members.size > existing.memberIds.split(',').size) {
          val expanded = existing.copy(memberIds = members.joinToString(","))
          groups[group.groupId] = expanded
          if (apply) dao.updateGroup(expanded)
          groupCount++
        }
        continue
      }
      groups[group.groupId] = group
      if (apply) dao.insertGroup(group)
      groupCount++
    }
    val previous = dao.groupEvents()
    val known = previous.map { it.eventId }.toSet()
    val used = previous.mapNotNull { it.paymentId }.toMutableSet()
    val byLocalId = ids.values.associateBy { it.id }
    val balances = mutableMapOf<String, PairBalances>()
    val reversedPairs = mutableSetOf<Triple<String, String, String>>()
    fun account(event: GroupEvent, reversed: Boolean, imported: Boolean) {
      val book = balances.getOrPut(event.groupId) { PairBalances() }
      if (reversed) {
        // A later bank reversal may have changed what was owed when a settlement was recorded.
        for (other in listOfNotNull(event.recipient) + event.shares().keys) {
          reversedPairs.add(Triple(event.groupId, other, event.payer))
          reversedPairs.add(Triple(event.groupId, event.payer, other))
        }
        return
      }
      val to = event.recipient
      if (imported && to != null && Triple(event.groupId, event.payer, to) !in reversedPairs) {
        require(book.owed(event.payer, to) >= event.paise) { "Check the order and amounts of group settlements in the CSV." }
      }
      book.apply(event)
    }
    for (row in previous) if (!row.removed) account(row, row.paymentId?.let { ids[it]?.reversed } == true, false)
    var eventCount = 0
    for (event in input.events) {
      if (event.eventId in known) { duplicates++; continue }
      val group = requireNotNull(groups[event.groupId]) { "Missing group for an expense or settlement." }
      val payment = event.paymentId?.let { id ->
        val match = ids[id] ?: aliases["csv:$id"]?.let(byLocalId::get)
        require(match?.portableId != null && used.add(requireNotNull(match.portableId))) { "Missing or already linked group payment." }
        match
      }
      val linked = event.copy(paymentId = payment?.portableId, time = payment?.visibleTime ?: event.time)
      linked.validate(group, payment)
      account(linked, payment?.reversed == true, true)
      if (apply) dao.insertGroupEvent(linked)
      eventCount++
    }
    return CsvPreview(added, duplicates, people.size - local.size, matches.size, ambiguous, groupCount, eventCount)
  }

  private fun aliasKey(row: CsvRow): String {
    if (row.hasPortableId) return "csv:${row.entry.portableId}"
    val fingerprint = fingerprint(row.entry)
    val occurrence = (occurrences[fingerprint] ?: 0) + 1
    occurrences[fingerprint] = occurrence
    return "csv:legacy:$fingerprint:$occurrence"
  }

  private fun recordAlias(key: String, id: Long) {
    aliases[key] = id
    if (apply) dao.insertSource(SourceEvent(key, id))
  }

  private fun matchReference(entry: Entry): Entry? {
    if (entry.reference.isNullOrEmpty()) return null
    return references[referenceKey(entry)].orEmpty().filter {
      compatible(it.bank, entry.bank) && compatible(it.account, entry.account)
    }.singleOrNull()
  }

  private fun compatible(first: String?, second: String?) =
    first == null || second == null || normalized(first) == normalized(second)

  private fun categoryId(category: Category?): Long? {
    if (category == null) return null
    val key = normalized(category.name)
    return categories.getOrPut(key) { category.copy(id = dao.insertCategory(category)) }.id
  }

  private fun typeId(name: String?, classification: String): Long? {
    if (name == null) return null
    var choice: String = name
    var suffix = 1
    while (true) {
      val existing = types[normalized(choice)]
      if (existing == null) {
        val type = TransactionType(name = choice, classification = classification)
        val id = dao.insertType(type)
        types[normalized(choice)] = type.copy(id = id)
        return id
      }
      if (existing.classification == classification) return existing.id
      val ending = " ($suffix)"
      choice = name.take(36 - ending.length) + ending
      suffix++
    }
  }

  companion object {
    private fun normalized(value: String) = value.trim().lowercase(Locale.ROOT)

    private fun referenceKey(entry: Entry) =
      listOf(entry.reference.orEmpty(), entry.visibleDirection, entry.kind, entry.visibleAmount.toString())

    private fun fingerprint(entry: Entry): String {
      val time = Instant.ofEpochMilli(entry.visibleTime).atZone(reportZone)
      val components = listOf(
        time.toLocalDate().toString(), if (entry.visibleTimeBasis == "date") "" else time.toLocalTime().withNano(0).toString(),
        entry.visibleDirection, entry.visibleAmount.toString(), entry.visibleKind,
        normalized(entry.visibleMerchant.orEmpty()), normalized(entry.personName ?: entry.balanceName().orEmpty()),
        normalized(entry.reference.orEmpty()),
      )
      return UpiParser.digest(components.joinToString("") { "${it.length}:$it" })
    }
  }
}
