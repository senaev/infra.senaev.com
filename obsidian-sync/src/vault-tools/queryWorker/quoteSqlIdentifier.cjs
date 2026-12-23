// A double-quoted SQL identifier, safe to put into SQL text whatever the name holds.
module.exports = { quoteSqlIdentifier: (value) => `"${value.replaceAll('"', '""')}"` };
