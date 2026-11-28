# SQL guide: MariaDB / MySQL and PostgreSQL (Neon)

## Always
- Parameterised queries only. Never build SQL by joining user input into strings.
  - Postgres (Neon serverless): ``await sql`SELECT * FROM companies WHERE slug = ${slug}` `` (tagged template is parameterised) or `sql.query('SELECT ... WHERE id = $1', [id])`.
  - MariaDB (Node `mariadb` / `mysql2`): `conn.query('SELECT * FROM product WHERE id = ?', [id])`.
  - Python: `cur.execute("SELECT ... WHERE id = %s", (id,))` (PyMySQL / psycopg).
- Test destructive statements on a copy. `DELETE`/`UPDATE` without `WHERE` is almost always a bug. Wrap multi-step changes in a transaction.

## Postgres (Neon) specifics
- Upsert: `INSERT INTO t (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;`
- `RETURNING *` gives back inserted/updated rows.
- Types: `text`, `integer`/`bigint`, `numeric(12,2)` for money (or integer cents), `timestamptz` (always with time zone), `jsonb` (query with `->`, `->>`, `@>`; index with GIN), `uuid` (`gen_random_uuid()`).
- Case-insensitive search: `ILIKE`, or `lower(col)` with an expression index; full text: `to_tsvector('english', text) @@ plainto_tsquery($1)`.
- `LIMIT/OFFSET` paging gets slow at depth: use keyset paging (`WHERE id > $last ORDER BY id LIMIT 50`).
- `EXPLAIN ANALYZE` to see the plan. Create indexes for columns in WHERE/JOIN/ORDER BY: `CREATE INDEX CONCURRENTLY idx_companies_slug ON companies(slug);`
- Neon serverless driver works over HTTP/WebSocket: fine in Vercel functions. Neon branches give a copy of the DB for testing.
- Identifiers are lower-cased unless quoted: avoid quoted mixed-case names.

## MariaDB / MySQL specifics
- Upsert: `INSERT INTO t (id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name);` (MariaDB 10.3+: also `name = VALUE(name)`; MySQL 8.0.19+: alias syntax `AS new ... name = new.name`).
- Use `utf8mb4` charset and `utf8mb4_unicode_ci` (or `utf8mb4_uca1400_ai_ci` on MariaDB 11) collation; plain `utf8` is 3-byte and loses emoji.
- Engine InnoDB (transactions, foreign keys). `AUTO_INCREMENT` ids. `DATETIME` has no time zone: store UTC.
- `RETURNING` works on MariaDB for INSERT/DELETE (10.5+), not on MySQL.
- JSON: MariaDB `JSON` is an alias of LONGTEXT with a check; query with `JSON_VALUE(col, '$.a')`, `JSON_EXTRACT`.
- Sequences and `CREATE OR REPLACE` exist in MariaDB, not MySQL.
- Paging: `LIMIT 50 OFFSET 100`; keyset paging is faster for deep pages.
- `EXPLAIN` / `ANALYZE FORMAT=JSON SELECT ...` (MariaDB) to inspect plans.
- CLI: `mariadb -u user -p dbname` (password prompted; never put passwords on the command line or in logs). Dump: `mariadb-dump --single-transaction dbname > backup.sql`.

## Portable SQL patterns
- Window functions (both): `ROW_NUMBER() OVER (PARTITION BY category ORDER BY score DESC)` for "top N per group".
- CTEs: `WITH ranked AS (...) SELECT * FROM ranked WHERE rn <= 10;` (MariaDB 10.2+).
- `COALESCE(a, b)`, `CASE WHEN ... THEN ... END`, `COUNT(*) FILTER (WHERE x)` is Postgres-only (MariaDB: `SUM(CASE WHEN x THEN 1 ELSE 0 END)`).
- String concat: Postgres `a || b`; MariaDB `CONCAT(a, b)` (`||` is OR unless sql_mode PIPES_AS_CONCAT).
- Booleans: Postgres `boolean`; MariaDB `TINYINT(1)`.

## Schema changes
- Add columns as nullable or with a default so existing rows stay valid. Backfill, then add NOT NULL.
- Keep migrations as numbered SQL files in the repo even if run by hand.
