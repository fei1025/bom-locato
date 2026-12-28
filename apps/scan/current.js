export async function current(api) {
  const doc = await api.dmt_SelectControl.getCurrentDocumentInfo();
  if (
    doc?.documentType !== 3 ||
    !doc.uuid ||
    !doc.parentProjectUuid ||
    !doc.tabId
  )
    throw Error("请打开并保存 PCB 后再生成");
  const tree = await api.dmt_EditorControl.getSplitScreenTree();
  const dirty = (node) =>
    node?.tabs?.some((t) => t.tabId === doc.tabId && t.isUnSaved === true) ||
    node?.children?.some(dirty);
  if (dirty(tree)) throw Error("当前板有未保存的修改，请保存后重试");
  const pcb = await api.dmt_Pcb.getCurrentPcbInfo();
  const project = await api.dmt_Project.getCurrentProjectInfo();
  if (
    !pcb?.name ||
    pcb.uuid !== doc.uuid ||
    pcb.parentProjectUuid !== doc.parentProjectUuid ||
    project?.uuid !== doc.parentProjectUuid
  )
    throw Error("PCB 尚未就绪，或工程已切换");
  return {
    id: doc.uuid,
    tab: doc.tabId,
    project: doc.parentProjectUuid,
    name: project.friendlyName || project.name,
    title: pcb.name,
  };
}
export function same(a, b) {
  return (
    a &&
    b &&
    ["id", "tab", "project", "name", "title"].every((k) => a[k] === b[k])
  );
}
