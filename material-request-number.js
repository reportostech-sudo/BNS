export function nextMaterialRequestNumber(project, requestDate, requests) {
  const code =
    String(project.code || project.id)
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 55) || String(project.id).slice(0, 8).toUpperCase();
  const prefix = `MR-${code}-${String(requestDate).slice(0, 4)}-`;
  let sequence = 0;
  for (const request of requests) {
    if (request.project_id !== project.id) continue;
    const number = String(request.request_no || '').toUpperCase();
    if (!number.startsWith(prefix)) continue;
    const suffix = number.slice(prefix.length),
      match = suffix.match(/^(\d+)(?:-\d+)?$/);
    if (match) sequence = Math.max(sequence, Number(match[1]));
  }
  return prefix + String(sequence + 1).padStart(4, '0');
}
