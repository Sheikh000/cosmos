package expo.modules.upicapture

import android.content.Context
import androidx.room.*
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Entity(
  tableName = "transactions",
  indices = [Index(value = ["time"]), Index(value = ["reference", "direction", "kind"]), Index(value = ["portableId"], unique = true)],
  foreignKeys = [
    ForeignKey(entity = Category::class, parentColumns = ["id"], childColumns = ["categoryId"], onDelete = ForeignKey.SET_NULL),
    ForeignKey(entity = TransactionType::class, parentColumns = ["id"], childColumns = ["customTypeId"], onDelete = ForeignKey.SET_NULL),
  ],
)
internal data class Entry(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val amountPaise: Long,
  val direction: String,
  val status: String,
  val kind: String,
  val time: Long,
  val timeBasis: String,
  val merchant: String?,
  val merchantKey: String?,
  val bank: String?,
  val account: String?,
  val reference: String?,
  val classification: String,
  @ColumnInfo(index = true) val customTypeId: Long? = null,
  @ColumnInfo(index = true) val categoryId: Long? = null,
  val purpose: String = "",
  val notes: String = "",
  val tags: String = "",
  val review: Boolean = false,
  val relatedId: Long? = null,
  val reversed: Boolean = false,
  val editedAmount: Long? = null,
  val editedDirection: String? = null,
  val editedTime: Long? = null,
  val editedMerchant: String? = null,
  val personName: String? = null,
  val personId: String? = null,
  val shareIds: String? = null,
  @ColumnInfo(defaultValue = "0") val repayment: Boolean = false,
  @ColumnInfo(defaultValue = "0") val deleted: Boolean = false,
  @ColumnInfo(defaultValue = "0") val revision: Long = 0,
  val groupShares: String? = null,
  val splitFriend: String? = null,
  @ColumnInfo(defaultValue = "0") val splitPaise: Long = 0,
  val portableId: String? = java.util.UUID.randomUUID().toString(),
) {
  val visibleDirection: String get() = editedDirection ?: direction
  val visibleAmount: Long get() = editedAmount ?: amountPaise
  val visibleTime: Long get() = editedTime ?: time
  val visibleMerchant: String? get() = (editedMerchant ?: merchant)?.ifBlank { null }
  val visibleKind: String get() = if (repayment) "repayment" else kind
  val visibleTimeBasis: String get() = if (editedTime != null) "date" else timeBasis

  fun asMap() = mapOf(
    "id" to id, "amountPaise" to visibleAmount, "direction" to visibleDirection,
    "status" to status, "kind" to visibleKind, "time" to visibleTime, "timeBasis" to visibleTimeBasis,
    "merchant" to visibleMerchant, "bank" to bank, "account" to account, "reference" to reference,
    "personName" to personName, "personId" to personId,
    "shares" to shares().map { mapOf("name" to it.name, "paise" to it.paise, "friendId" to it.friendId) }, "splitPaise" to splitPaise,
    "classification" to classification, "customTypeId" to customTypeId, "categoryId" to categoryId, "purpose" to purpose,
    "notes" to notes, "tags" to tags, "review" to review, "reversed" to reversed,
  )
}

@Entity(tableName = "categories")
internal data class Category(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  @ColumnInfo(collate = ColumnInfo.NOCASE) val name: String,
  val color: String,
  @ColumnInfo(defaultValue = "'shape-outline'") val icon: String = "shape-outline",
)

@Entity(tableName = "transaction_types", indices = [Index(value = ["name"], unique = true)])
internal data class TransactionType(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  @ColumnInfo(collate = ColumnInfo.NOCASE) val name: String,
  val classification: String,
)

@Entity(
  tableName = "rules",
  primaryKeys = ["merchantKey", "direction"],
  foreignKeys = [ForeignKey(entity = Category::class, parentColumns = ["id"], childColumns = ["categoryId"], onDelete = ForeignKey.CASCADE)],
)
internal data class CategoryRule(val merchantKey: String, val direction: String, @ColumnInfo(index = true) val categoryId: Long)

@Entity(tableName = "source_events")
internal data class SourceEvent(@PrimaryKey val key: String, val entryId: Long)

@Entity(tableName = "parsing_patterns")
internal data class Pattern(
  @PrimaryKey val anchor: String,
  val direction: String,
  val enabled: Boolean = true,
)

@Entity(tableName = "friends", indices = [Index(value = ["friendId"], unique = true)])
internal data class Friend(@PrimaryKey val key: String, val name: String,
  @ColumnInfo(defaultValue = "''") val friendId: String = java.util.UUID.randomUUID().toString(),
  val parentId: String? = null,
  val nickname: String? = null,
  @ColumnInfo(defaultValue = "0") val archived: Boolean = false,
  val reminder: String? = null,
)

@Entity(tableName = "payment_matches")
internal data class PaymentMatch(@PrimaryKey val identifier: String, val friendId: String)

@Entity(tableName = "recovery")
internal data class Recovery(@PrimaryKey val entryId: Long, val expires: Long)

@Entity(tableName = "monthly_expenses")
internal data class MonthlyExpense(
  @PrimaryKey val seed: Long, val name: String, val paise: Long, val category: Long?,
  val anchor: Int, val due: String,
)

@Entity(tableName = "monthly_payments")
internal data class MonthlyPayment(@PrimaryKey val entryId: Long, val seed: Long)

@Dao
internal interface LedgerDao {
  @Insert fun addRecovery(row: Recovery)
  @Query("SELECT * FROM recovery ORDER BY expires DESC") fun recovery(): List<Recovery>
  @Query("DELETE FROM recovery WHERE entryId = :id") fun forget(id: Long)
  @Insert fun addMonthly(row: MonthlyExpense)
  @Update fun advance(row: MonthlyExpense)
  @Query("SELECT * FROM monthly_expenses ORDER BY due, name") fun monthly(): List<MonthlyExpense>
  @Query("DELETE FROM monthly_expenses WHERE seed = :seed") fun stopMonthly(seed: Long)
  @Insert fun markPaid(row: MonthlyPayment)
  @Query("SELECT entryId FROM monthly_payments") fun usedPayments(): List<Long>
  @Query("DELETE FROM monthly_payments WHERE seed = :seed") fun releasePayments(seed: Long)
  @Query("SELECT * FROM contact_links") fun contactLinks(): List<ContactLink>
  @Insert fun insertContact(link: ContactLink)
  @Update fun updateContact(link: ContactLink)
  @Query("DELETE FROM contact_links WHERE friendId = :id") fun unlinkContact(id: String)

  @Query("SELECT * FROM expense_groups ORDER BY title COLLATE NOCASE") fun expenseGroups(): List<ExpenseGroup>
  @Query("SELECT * FROM group_events ORDER BY localId DESC") fun groupEvents(): List<GroupEvent>
  @Query("SELECT * FROM transactions WHERE portableId IN (SELECT paymentId FROM group_events WHERE removed = 0)")
  fun groupPayments(): List<Entry>
  @Insert fun insertGroup(group: ExpenseGroup)
  @Update fun updateGroup(group: ExpenseGroup)
  @Insert fun insertGroupEvent(event: GroupEvent)
  @Update fun updateGroupEvent(event: GroupEvent)

  @Query("""
    SELECT * FROM transactions WHERE deleted = 0
      AND ((editedTime IS NULL AND time >= :start AND time < :end) OR (editedTime >= :start AND editedTime < :end))
    ORDER BY coalesce(editedTime, time) DESC, id DESC
  """)
  fun entries(start: Long, end: Long): List<Entry>

  @Query("SELECT * FROM transactions WHERE deleted = 0 ORDER BY coalesce(editedTime, time) DESC, id DESC")
  fun exportEntries(): List<Entry>

  @Query("SELECT * FROM transactions")
  fun importIndex(): List<Entry>

  @Query("SELECT * FROM source_events WHERE `key` LIKE 'csv:%'")
  fun csvSources(): List<SourceEvent>

  @Query("""
    SELECT * FROM transactions WHERE deleted = 0 AND status = 'posted' AND reversed = 0 AND review = 0
      AND (splitPaise > 0 OR repayment = 1 OR classification IN ('lent', 'owed'))
    ORDER BY coalesce(editedTime, time) DESC, id DESC
  """)
  fun balanceEntries(): List<Entry>

  @Query("SELECT * FROM transactions WHERE id = :id")
  fun entry(id: Long): Entry?

  @Query("SELECT * FROM transactions WHERE reference = :reference AND direction = :direction AND kind = :kind AND amountPaise = :amount")
  fun byReference(reference: String, direction: String, kind: String, amount: Long): List<Entry>

  @Query("SELECT * FROM transactions WHERE reference = :reference AND direction = 'debit' AND kind = 'payment' AND status = 'posted' AND amountPaise = :amount")
  fun originalDebits(reference: String, amount: Long): List<Entry>

  @Query("SELECT * FROM payment_matches") fun paymentMatches(): List<PaymentMatch>
  @Insert(onConflict = OnConflictStrategy.REPLACE) fun rememberMatch(match: PaymentMatch)
  @Query("DELETE FROM payment_matches WHERE identifier = :identifier") fun forgetMatch(identifier: String)
  @Update fun updateFriend(friend: Friend)
  @Query("SELECT DISTINCT entryId FROM source_events WHERE `key` LIKE 'sms:%' OR `key` LIKE 'paste:%'")
  fun upiIds(): List<Long>
  @Insert(onConflict = OnConflictStrategy.IGNORE) fun insertFriend(friend: Friend): Long
  @Query("SELECT * FROM friends") fun friends(): List<Friend>

  @Insert fun insert(entry: Entry): Long
  @Update fun update(entry: Entry)
  @Query("SELECT entryId FROM source_events WHERE `key` = :key") fun source(key: String): Long?
  @Insert fun insertSource(event: SourceEvent)

  @Query("SELECT * FROM categories ORDER BY id") fun categories(): List<Category>
  @Query("SELECT id FROM categories WHERE name = :name COLLATE NOCASE AND id != :except LIMIT 1")
  fun categoryWithName(name: String, except: Long): Long?
  @Insert fun insertCategory(category: Category): Long
  @Update fun updateCategory(category: Category)
  @Query("DELETE FROM categories WHERE id = :id") fun deleteCategory(id: Long)

  @Query("SELECT * FROM transaction_types ORDER BY name")
  fun types(): List<TransactionType>

  @Query("SELECT * FROM transaction_types WHERE id = :id")
  fun type(id: Long): TransactionType?

  @Query("SELECT id FROM transaction_types WHERE name = :name LIMIT 1")
  fun typeWithName(name: String): Long?

  @Insert fun insertType(type: TransactionType): Long

  @Query("SELECT * FROM rules ORDER BY merchantKey COLLATE NOCASE, direction")
  fun rules(): List<CategoryRule>

  @Query("SELECT categoryId FROM rules WHERE merchantKey = :key AND direction = :direction")
  fun rule(key: String, direction: String): Long?
  @Upsert fun putRule(rule: CategoryRule)
  @Query("DELETE FROM rules WHERE merchantKey = :key AND direction = :direction")
  fun deleteRule(key: String, direction: String)

  @Query("SELECT * FROM parsing_patterns ORDER BY anchor") fun patterns(): List<Pattern>
  @Upsert fun putPattern(pattern: Pattern)
  @Query("UPDATE parsing_patterns SET enabled = :enabled WHERE anchor = :anchor")
  fun setPattern(anchor: String, enabled: Boolean)
}

@Database(
  entities = [Entry::class, Category::class, CategoryRule::class, SourceEvent::class, Pattern::class, TransactionType::class, Friend::class, PaymentMatch::class, ExpenseGroup::class, GroupEvent::class, ContactLink::class,
    Recovery::class, MonthlyExpense::class, MonthlyPayment::class, DirectCache::class, PendingLoan::class],
  version = 13,
  exportSchema = false,
)
internal abstract class LedgerDatabase : RoomDatabase() {
  abstract fun ledger(): LedgerDao
  abstract fun direct(): DirectDao

  companion object {
    private val migrationTo2 = object : Migration(1, 2) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT 'shape-outline'")
        defaultCategories.forEach { category ->
          db.execSQL("UPDATE categories SET icon = ? WHERE name = ? COLLATE NOCASE", arrayOf(category.icon, category.name))
        }
        db.execSQL("""
          CREATE TABLE transaction_types (
            id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
            name TEXT COLLATE NOCASE NOT NULL,
            classification TEXT NOT NULL
          )
        """.trimIndent())
        db.execSQL("CREATE UNIQUE INDEX index_transaction_types_name ON transaction_types (name)")
        db.execSQL("ALTER TABLE transactions ADD COLUMN customTypeId INTEGER REFERENCES transaction_types(id) ON DELETE SET NULL")
        db.execSQL("CREATE INDEX index_transactions_customTypeId ON transactions (customTypeId)")
      }
    }

    private val migrationTo3 = object : Migration(2, 3) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE transactions ADD COLUMN editedAmount INTEGER")
        db.execSQL("ALTER TABLE transactions ADD COLUMN editedDirection TEXT")
        db.execSQL("ALTER TABLE transactions ADD COLUMN editedTime INTEGER")
        db.execSQL("ALTER TABLE transactions ADD COLUMN editedMerchant TEXT")
        db.execSQL("ALTER TABLE transactions ADD COLUMN personName TEXT")
        db.execSQL("ALTER TABLE transactions ADD COLUMN repayment INTEGER NOT NULL DEFAULT 0")
        db.execSQL("ALTER TABLE transactions ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0")
        db.execSQL("ALTER TABLE transactions ADD COLUMN revision INTEGER NOT NULL DEFAULT 0")
      }
    }

    private val migrationTo4 = object : Migration(3, 4) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE transactions ADD COLUMN portableId TEXT")
        db.execSQL("UPDATE transactions SET portableId = lower(hex(randomblob(16)))")
        db.execSQL("CREATE UNIQUE INDEX index_transactions_portableId ON transactions (portableId)")
      }
    }

    private val migrationTo5 = object : Migration(4, 5) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE transactions ADD COLUMN splitFriend TEXT")
        db.execSQL("ALTER TABLE transactions ADD COLUMN splitPaise INTEGER NOT NULL DEFAULT 0")
        db.execSQL("CREATE TABLE friends (`key` TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL)")
      }
    }

    private val migrationTo6 = object : Migration(5, 6) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE transactions ADD COLUMN groupShares TEXT")
      }
    }

    private val migrationTo7 = object : Migration(6, 7) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE friends ADD COLUMN friendId TEXT NOT NULL DEFAULT ''")
        db.execSQL("UPDATE friends SET friendId = lower(hex(randomblob(16)))")
        db.execSQL("ALTER TABLE friends ADD COLUMN parentId TEXT")
      }
    }

    private val migrationTo8 = object : Migration(7, 8) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE friends ADD COLUMN nickname TEXT")
        db.execSQL("ALTER TABLE friends ADD COLUMN archived INTEGER NOT NULL DEFAULT 0")
        db.execSQL("ALTER TABLE friends ADD COLUMN reminder TEXT")
        db.execSQL("CREATE TABLE payment_matches (identifier TEXT NOT NULL PRIMARY KEY, friendId TEXT NOT NULL)")
      }
    }

    private val migrationTo9 = object : Migration(8, 9) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE transactions ADD COLUMN personId TEXT")
        db.execSQL("ALTER TABLE transactions ADD COLUMN shareIds TEXT")
        db.execSQL("CREATE UNIQUE INDEX index_friends_friendId ON friends(friendId)")
        val ids = mutableMapOf<String, String>()
        db.query("SELECT `key`, friendId FROM friends").use { rows ->
          while (rows.moveToNext()) ids[rows.getString(0)] = rows.getString(1)
        }
        fun identify(name: String): String = ids.getOrPut(personKey(name)) {
          val id = java.util.UUID.randomUUID().toString()
          db.execSQL("INSERT INTO friends (`key`, name, friendId) VALUES (?, ?, ?)", arrayOf(personKey(name), name, id))
          id
        }
        val expected = mutableMapOf<Long, Pair<String?, String?>>()
        // Include inactive rows so a later reversal or restore cannot reassign a payment.
        db.query("""SELECT id, coalesce(personName, editedMerchant, merchant), splitFriend, groupShares,
          coalesce(editedAmount, amountPaise) FROM transactions
          WHERE splitPaise > 0 OR repayment = 1 OR classification IN ('lent','owed')""").use { rows ->
          while (rows.moveToNext()) {
            val shares = when {
              !rows.isNull(3) -> decodeShares(rows.getString(3), rows.getLong(4)).map { identify(it.name) }
              !rows.isNull(2) -> listOf(identify(rows.getString(2)))
              else -> emptyList()
            }
            val person = if (shares.isEmpty()) rows.getString(1)?.takeIf { it.isNotBlank() }?.let(::identify) else null
            val shareIds = shares.takeIf { it.isNotEmpty() }?.joinToString(",")
            expected[rows.getLong(0)] = person to shareIds
          }
        }
        for ((id, assignment) in expected) {
          db.execSQL("UPDATE transactions SET personId = ?, shareIds = ? WHERE id = ?",
            arrayOf(assignment.first, assignment.second, id))
        }
        // Fail the upgrade transaction rather than accepting incomplete associations.
        db.query("""SELECT id, personId, shareIds FROM transactions
          WHERE splitPaise > 0 OR repayment = 1 OR classification IN ('lent','owed')""").use { rows ->
          while (rows.moveToNext()) {
            check(expected.remove(rows.getLong(0)) == (rows.getString(1) to rows.getString(2)))
          }
        }
        check(expected.isEmpty())
      }
    }

    private val migrationTo10 = object : Migration(9, 10) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("CREATE TABLE expense_groups (groupId TEXT NOT NULL PRIMARY KEY, title TEXT NOT NULL, memberIds TEXT NOT NULL)")
        db.execSQL("""CREATE TABLE group_events (
          localId INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, eventId TEXT NOT NULL, groupId TEXT NOT NULL,
          title TEXT NOT NULL, time INTEGER NOT NULL, paise INTEGER NOT NULL, payer TEXT NOT NULL,
          recipient TEXT, portions TEXT NOT NULL, paymentId TEXT, removed INTEGER NOT NULL
        )""")
        db.execSQL("CREATE UNIQUE INDEX index_group_events_eventId ON group_events(eventId)")
        db.execSQL("CREATE UNIQUE INDEX index_group_events_paymentId ON group_events(paymentId)")
        db.execSQL("CREATE INDEX index_group_events_groupId ON group_events(groupId)")
      }
    }

    private val migrationTo11 = object : Migration(10, 11) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("""CREATE TABLE contact_links (
          friendId TEXT NOT NULL PRIMARY KEY, lookupKey TEXT NOT NULL, number TEXT NOT NULL,
          missing INTEGER NOT NULL, previousName TEXT NOT NULL)""")
        db.execSQL("CREATE UNIQUE INDEX index_contact_links_lookupKey ON contact_links(lookupKey)")
        db.execSQL("CREATE UNIQUE INDEX index_contact_links_number ON contact_links(number)")
      }
    }

    private val migrationTo12 = object : Migration(11, 12) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("CREATE TABLE recovery (entryId INTEGER NOT NULL PRIMARY KEY, expires INTEGER NOT NULL)")
        db.execSQL("""CREATE TABLE monthly_expenses (seed INTEGER NOT NULL PRIMARY KEY,
          name TEXT NOT NULL, paise INTEGER NOT NULL, category INTEGER, anchor INTEGER NOT NULL, due TEXT NOT NULL)""")
        db.execSQL("CREATE TABLE monthly_payments (entryId INTEGER NOT NULL PRIMARY KEY, seed INTEGER NOT NULL)")
      }
    }

    private val migrationTo13 = object : Migration(12, 13) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("CREATE TABLE direct_cache (owner TEXT NOT NULL PRIMARY KEY, payload TEXT NOT NULL)")
        db.execSQL("""CREATE TABLE direct_outbox (operationId TEXT NOT NULL PRIMARY KEY,
          owner TEXT NOT NULL, targetId TEXT NOT NULL, kind TEXT NOT NULL, direction TEXT NOT NULL,
          amountPaise INTEGER NOT NULL, time INTEGER NOT NULL, rejected INTEGER NOT NULL)""")
      }
    }

    @Volatile private var instance: LedgerDatabase? = null

    fun get(context: Context): LedgerDatabase = instance ?: synchronized(this) {
      instance ?: Room.databaseBuilder(
        context.applicationContext, LedgerDatabase::class.java, "cosmos.db",
      ).addCallback(object : RoomDatabase.Callback() {
        override fun onOpen(db: SupportSQLiteDatabase) {
          finishBackupRestore(context.applicationContext, db)
        }
      }).addMigrations(migrationTo2, migrationTo3, migrationTo4, migrationTo5, migrationTo6, migrationTo7, migrationTo8, migrationTo9, migrationTo10, migrationTo11, migrationTo12, migrationTo13).build().also { instance = it }
    }
  }
}


internal val defaultCategories = listOf(
  Category(name = "Food", color = "#D98358", icon = "silverware-fork-knife"),
  Category(name = "Transport", color = "#5279AE", icon = "train-car"),
  Category(name = "Groceries", color = "#648660", icon = "basket-outline"),
  Category(name = "Bills", color = "#A27A49", icon = "receipt-text-outline"),
  Category(name = "Shopping", color = "#A06684", icon = "shopping-outline"),
  Category(name = "Health", color = "#548D83", icon = "heart-pulse"),
  Category(name = "Entertainment", color = "#806EB0", icon = "movie-open-outline"),
  Category(name = "Rent", color = "#967B65", icon = "home-outline"),
  Category(name = "Other", color = "#74847B", icon = "dots-horizontal"),
)
