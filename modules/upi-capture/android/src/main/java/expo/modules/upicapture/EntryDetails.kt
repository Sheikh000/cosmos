package expo.modules.upicapture

import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class EntryDetails : Record {
  @Field var classification: String = "expense"
  @Field var customTypeId: Long? = null
  @Field var categoryId: Long? = null
  @Field var purpose: String = ""
  @Field var notes: String = ""
  @Field var tags: String = ""
  @Field var remember: Boolean = false
}

class ShareDraft : Record {
  @Field var friendId: String? = null
  @Field var name: String = ""
  @Field var amount: String = ""
}

class ManualEntry : Record {
  @Field var friendId: String? = null
  @Field var shares: List<ShareDraft> = emptyList()
  @Field var amount: String = ""
  @Field var friendName: String? = null
  @Field var merchant: String = ""
  @Field var date: String = ""
  @Field var direction: String = "debit"
  @Field var details: EntryDetails = EntryDetails()
}

class RepaymentDraft : Record {
  @Field var friendId: String? = null
  @Field var entryId: Long? = null
  @Field var amount: String = ""
  @Field var date: String = ""
  @Field var direction: String = "credit"
  @Field var notes: String = ""
}

class FriendChange : Record {
  @Field var action: String = ""
  @Field var nickname: String = ""
  @Field var reminder: String = ""
  @Field var owner: String = ""
  @Field var target: String = ""
  @Field var name: String = ""
  @Field var ids: List<Long> = emptyList()
}

class GroupDraft : Record {
  @Field var action: String = ""
  @Field var groupId: String = ""
  @Field var title: String = ""
  @Field var newNames: List<String> = emptyList()
  @Field var members: List<String> = emptyList()
  @Field var payer: String = ""
  @Field var recipient: String = ""
  @Field var amount: String = ""
  @Field var date: String = ""
  @Field var shares: List<ShareDraft> = emptyList()
  @Field var entryId: Long? = null
  @Field var eventId: String = ""
}
