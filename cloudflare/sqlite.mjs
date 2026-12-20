// Keep the SQL and constraints shared with Node. Durable Objects supply
// transactionSync and always enforce foreign keys at the storage boundary.
export function database(storage) {
  const { sql } = storage;
  function unpack(row) {
    if (row)
      for (const [key, value] of Object.entries(row)) {
        if (value instanceof ArrayBuffer) row[key] = Buffer.from(value);
      }
    return row;
  }
  return {
    transactionSync: (action) => storage.transactionSync(action),
    exec(statement) {
      if (/^PRAGMA foreign_keys\s*=\s*ON$/i.test(statement)) {
        if (sql.exec('PRAGMA foreign_keys').one().foreign_keys !== 1)
          throw Error('Foreign keys required');
        return;
      }
      sql.exec(statement);
    },
    prepare(statement) {
      const execute = (...args) => sql.exec(statement, ...args);
      return {
        get: (...args) => unpack(execute(...args).next().value),
        all: (...args) =>
          execute(...args)
            .toArray()
            .map(unpack),
        run(...args) {
          execute(...args);
          // rowsWritten includes index maintenance. SQLite changes() counts
          // affected records, including zero for duplicate credit attempts.
          return sql.exec('SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid').one();
        },
      };
    },
  };
}
