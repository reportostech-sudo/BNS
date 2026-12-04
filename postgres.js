import pg from 'pg';
// A SQL DATE is a calendar day, not a timezone-dependent JavaScript instant.
pg.types.setTypeParser(1082, (value) => value);
export default pg;
