export function selectProviders(providers: any[], chunkSize: number, rf: number) {
  const available = providers.filter(p => p.quota_total - p.quota_used > chunkSize);
  available.sort((a, b) => (b.quota_total - b.quota_used) - (a.quota_total - a.quota_used));
  
  const selected = [];
  const typesUsed = new Set();
  
  for (const p of available) {
    if (!typesUsed.has(p.provider_type)) {
      selected.push(p);
      typesUsed.add(p.provider_type);
      if (selected.length === rf) break;
    }
  }
  
  // If we can't find distinct types, fill with whatever is available
  if (selected.length < rf) {
    for (const p of available) {
      if (!selected.includes(p)) {
        selected.push(p);
        if (selected.length === rf) break;
      }
    }
  }
  
  if (selected.length < rf) {
    console.warn(`Could only select ${selected.length} providers, requested RF=${rf}`);
  }
  
  return selected;
}
