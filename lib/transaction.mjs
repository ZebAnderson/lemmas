// No transaction spans an await. That keeps expensive work outside the write lock.
export function atomic(db, action) {
  if (db.transactionSync) return db.transactionSync(action);
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = action();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
