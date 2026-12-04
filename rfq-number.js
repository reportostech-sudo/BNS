export function nextRfqNumber(project, issueDate, rfqs) {
  const code =
      String(project.code || project.id)
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 50) || String(project.id).slice(0, 8).toUpperCase(),
    prefix = `RFQ-${code}-${String(issueDate).slice(0, 4)}-`;
  let sequence = 0;
  for (const rfq of rfqs) {
    if (rfq.project_id !== project.id) continue;
    const number = String(rfq.rfq_no || '').toUpperCase();
    if (!number.startsWith(prefix)) continue;
    const suffix = number.slice(prefix.length);
    if (/^\d+$/.test(suffix)) sequence = Math.max(sequence, Number(suffix));
  }
  return prefix + String(sequence + 1).padStart(4, '0');
}
