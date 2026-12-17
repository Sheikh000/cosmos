package expo.modules.upicapture

import androidx.room.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

@Entity(tableName = "direct_cache")
internal data class DirectCache(@PrimaryKey val owner: String, val payload: String)

@Entity(tableName = "direct_outbox")
internal data class PendingLoan(
  @PrimaryKey val operationId: String,
  val owner: String,
  val targetId: String,
  val kind: String,
  val direction: String,
  val amountPaise: Long,
  val time: Long,
  val rejected: Boolean = false,
) {
  fun command() = JSONObject().put("operationId", operationId).put("targetId", targetId)
    .put("kind", kind).put("direction", direction).put("amountPaise", amountPaise).put("time", time)
}

@Dao
internal interface DirectDao {
  @Query("SELECT payload FROM direct_cache WHERE owner = :owner") fun cache(owner: String): String?
  @Upsert fun store(cache: DirectCache)
  @Insert fun enqueue(loan: PendingLoan)
  @Query("SELECT * FROM direct_outbox WHERE owner = :owner ORDER BY time, operationId")
  fun pending(owner: String): List<PendingLoan>
  @Query("UPDATE direct_outbox SET rejected = 1 WHERE owner = :owner AND operationId = :id")
  fun reject(owner: String, id: String)
  @Query("DELETE FROM direct_outbox WHERE owner = :owner AND operationId = :id")
  fun remove(owner: String, id: String)
  @Query("DELETE FROM direct_cache WHERE owner = :owner") fun forget(owner: String)
  @Query("DELETE FROM direct_outbox WHERE owner = :owner") fun discard(owner: String)
}

// One cache per authenticated account. Each space contains its server revision and visible events.
internal class DirectLedger(private val db: LedgerDatabase) {
  private val dao = db.direct()

  fun clear(owner: String, discardPending: Boolean) = db.runInTransaction(Runnable {
    dao.forget(owner)
    if (discardPending) dao.discard(owner)
  })

  fun read(owner: String): JSONObject {
    val pending = JSONArray()
    for (loan in dao.pending(owner)) pending.put(loan.command().put("rejected", loan.rejected))
    return JSONObject(dao.cache(owner) ?: "{}").put("pending", pending)
  }

  fun enqueue(owner: String, fields: Map<String, String>) {
    val targetId = fields.getValue("targetId")
    val kind = fields.getValue("kind")
    val direction = fields.getValue("direction")
    val amount = fields.getValue("amountPaise").toLong()
    require(amount in 1L..9007199254740991L && direction in listOf("lent", "owed"))
    val targets = read(owner).getJSONArray("targets")
    require((0 until targets.length()).any {
      val target = targets.getJSONObject(it)
      target.getString("id") == targetId && target.getString("kind") == kind && !target.optBoolean("unavailable")
    })
    dao.enqueue(PendingLoan(UUID.randomUUID().toString(), owner, targetId, kind, direction, amount, System.currentTimeMillis()))
  }

  fun dismiss(owner: String, id: String) {
    require(dao.pending(owner).any { it.operationId == id && it.rejected })
    dao.remove(owner, id)
  }

  fun sync(owner: String, post: (String, JSONObject) -> JSONObject) {
    val acknowledged = mutableListOf<String>()
    for (loan in dao.pending(owner).filterNot { it.rejected }.take(10)) {
      try {
        post("loans", loan.command())
        acknowledged.add(loan.operationId)
      } catch (error: DirectRejection) {
        dao.reject(owner, loan.operationId)
      }
    }
    val previous = read(owner).optJSONArray("spaces") ?: JSONArray()
    val byId = mutableMapOf<String, JSONObject>()
    val cursors = JSONObject()
    for (i in 0 until previous.length()) {
      val space = previous.getJSONObject(i)
      val id = space.getString("spaceId")
      byId[id] = space
      if (i < 40) cursors.put(id, space.getLong("revision"))
    }
    val response = post("sync", JSONObject().put("cursors", cursors))
    val changes = response.getJSONArray("changes")
    for (i in 0 until changes.length()) {
      val space = changes.getJSONObject(i)
      byId[space.getString("spaceId")] = space
    }
    val ids = response.getJSONArray("spaceIds")
    val spaces = JSONArray()
    for (i in 0 until ids.length()) spaces.put(byId.getValue(ids.getString(i)))
    val cache = JSONObject().put("spaces", spaces).put("targets", response.getJSONArray("targets"))
    // A lost response leaves the same operation in the queue. The server replays its receipt.
    db.runInTransaction(Runnable {
      dao.store(DirectCache(owner, cache.toString()))
      acknowledged.forEach { dao.remove(owner, it) }
    })
  }
}

internal class DirectRejection : Exception()
