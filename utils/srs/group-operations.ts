import type { SrsGroupOperation, SrsGroupResults } from '../messaging.ts';
import type { SrsDB } from './db.ts';
import { addCardToGroup, createGroup, deleteGroup, getGroupCards, getGroups, removeCardFromGroup } from './groups.ts';

/** The background's side of the `srsGroups` message: one word-group operation against the SRS database. */
export async function runGroupOperation<O extends SrsGroupOperation>(db: SrsDB, operation: O): Promise<SrsGroupResults[O['op']]> {
  const op: SrsGroupOperation = operation;
  let result: SrsGroupResults[keyof SrsGroupResults];
  switch (op.op) {
    case 'list':
      result = await getGroups(db);
      break;
    case 'create':
      result = await createGroup(db, op.name);
      break;
    case 'delete':
      result = await deleteGroup(db, op.groupId);
      break;
    case 'cards':
      result = await getGroupCards(db, op.groupId);
      break;
    case 'addCard':
      result = await addCardToGroup(db, op.cardId, op.groupId);
      break;
    case 'removeCard':
      result = await removeCardFromGroup(db, op.cardId, op.groupId);
      break;
  }
  return result as SrsGroupResults[O['op']];
}
