// Built-in SQLite functions that the query workers allow: deterministic, no file or network access.
module.exports = {
    allowedSqlFunctions: new Set('group_concat row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value abs avg coalesce concat concat_ws count date datetime format glob hex if ifnull iif instr julianday length like likelihood likely lower ltrim max min nullif printf quote replace round rtrim sign strftime string_agg substr substring sum time timediff total trim typeof unicode unixepoch unlikely upper'.split(' ')),
};
