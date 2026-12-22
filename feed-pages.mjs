export const feedPageSize = 40;
export const feedOrder = 'date.desc,importance.desc,published_at.desc.nullslast,id.asc';
const feedTopics = ['ai', 'models', 'cloud', 'cyber', 'tech'];

export function feedTopicValues(topic) {
  if (!feedTopics.includes(topic)) return null;
  return topic === 'ai' ? ['ai', 'models'] : [topic];
}

export function feedCursor(row) {
  return JSON.stringify([row.date, row.importance, row.published_at, row.id]);
}

export function parseFeedCursor(value) {
  try {
    const cursor = JSON.parse(value);
    if (!Array.isArray(cursor) || cursor.length !== 4) return null;
    const [date, importance, published, id] = cursor;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !Number.isInteger(importance) || importance < -2147483648 || importance > 2147483647
      || (published !== null && (typeof published !== 'string'
        || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(published)))
      || typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
    return cursor;
  } catch { return null; }
}

// Match the complete editorial order, including articles without a publication time.
export function afterFeedCursor(cursor) {
  const [date, importance, published, id] = cursor;
  const sameDate = `date.eq.${date},importance.eq.${importance}`;
  const afterTime = published === null ? `and(published_at.is.null,id.gt.${id})`
    : `published_at.lt."${published}",published_at.is.null,and(published_at.eq."${published}",id.gt.${id})`;
  return `date.lt.${date},and(date.eq.${date},importance.lt.${importance}),and(${sameDate},or(${afterTime}))`;
}

export function feedPage(rows) {
  const page = rows.slice(0, feedPageSize);
  return { rows: page, next: rows.length > feedPageSize ? feedCursor(page.at(-1)) : null };
}
