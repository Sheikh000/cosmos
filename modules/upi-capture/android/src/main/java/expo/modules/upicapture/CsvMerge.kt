package expo.modules.upicapture

import java.time.Instant
import java.util.Locale

internal data class CsvPreview(val added: Int, val duplicates: Int)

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

  fun merge(rows: List<CsvRow>): CsvPreview {
    var added = 0
    var duplicates = 0
    for (row in rows) {
      val entry = row.entry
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
      val inserted = if (apply) {
        val ready = entry.copy(categoryId = categoryId(row.category), customTypeId = typeId(row.typeName, entry.classification))
        ready.shares().forEach { dao.insertFriend(Friend(personKey(it.name), it.name)) }
        ready.copy(id = dao.insert(ready))
      } else {
        entry.copy(id = -(added + 1).toLong())
      }
      inserted.portableId?.let { ids[it] = inserted }
      if (inserted.reference != null) references.getOrPut(referenceKey(inserted), ::mutableListOf).add(inserted)
      recordAlias(key, inserted.id)
      added++
    }
    return CsvPreview(added, duplicates)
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
