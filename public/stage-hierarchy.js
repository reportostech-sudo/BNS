export function stageParentIds(projectId, stages, packages) {
  const scopedStages = stages.filter((stage) => stage.project_id === projectId);
  const scopedPackages = packages.filter((pkg) => pkg.project_id === projectId);
  const byCode = new Map(scopedPackages.map((pkg) => [pkg.code, pkg]));
  const byId = new Map(scopedPackages.map((pkg) => [pkg.id, pkg]));
  const byPackage = new Map();
  for (const stage of scopedStages)
    if (stage.cost_code_id && !byPackage.has(stage.cost_code_id))
      byPackage.set(stage.cost_code_id, stage.id);
  return new Map(
    scopedStages.map((stage) => {
      const seen = new Set([stage.cost_code_id]);
      let code = byId.get(stage.cost_code_id)?.parent_code;
      while (code) {
        const parent = byCode.get(code);
        if (!parent || seen.has(parent.id)) break;
        seen.add(parent.id);
        if (byPackage.has(parent.id)) return [stage.id, byPackage.get(parent.id)];
        code = parent.parent_code;
      }
      return [stage.id, null];
    }),
  );
}
