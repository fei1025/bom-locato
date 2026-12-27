// The editor can load menu commands and startup hooks in separate scopes.
const topic = "pcblink56fca39c.generate";
let reading = false;
export function activate() {}
function notify(text, type = "info", seconds = 5) {
  eda.sys_Message.showToastMessage("PCBLink · " + text, type, seconds);
}
async function current() {
  const doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
  if (doc?.documentType !== 3 || !doc.uuid || !doc.parentProjectUuid)
    throw Error("请先保存工程并选中 PCB 编辑页");
  if (!(await eda.dmt_EditorControl.waitForDocumentReady(doc.tabId, 5000)))
    throw Error("当前 PCB 未就绪，请稍后重试");
  const pcb = await eda.dmt_Pcb.getCurrentPcbInfo();
  const project = await eda.dmt_Project.getCurrentProjectInfo();
  if (
    !pcb?.name ||
    pcb.uuid !== doc.uuid ||
    pcb.parentProjectUuid !== project?.uuid ||
    doc.parentProjectUuid !== project.uuid
  )
    throw Error("当前工程或 PCB 已切换，请重试");
  return {
    boardId: doc.uuid,
    boardName: pcb.name,
    projectId: project.uuid,
    tabId: doc.tabId,
  };
}

function send(request) {
  return new Promise((resolve) => {
    let done = false,
      tries = 0;
    const ack = eda.sys_MessageBus.subscribeOncePublic(
      topic + ".ack." + request.at,
      () => {
        done = true;
        resolve(true);
      },
    );
    function attempt() {
      if (done) return;
      if (++tries > 6) {
        ack.cancel();
        resolve(false);
        return;
      }
      eda.sys_MessageBus.publishPublic(topic, request);
      if (!done)
        eda.sys_Timer.setTimeoutTimer(
          "pcblink-" + request.at + "-" + tries,
          500,
          attempt,
        );
    }
    attempt();
  });
}
export async function generateLocal() {
  if (reading) {
    notify("上次请求正在处理中，请勿重复点击", "warn");
    return;
  }
  reading = true;
  try {
    const info = await current();
    if (await send({ ...info, at: Date.now() }))
      notify(info.boardName + " · 本机助手已接收，正在校验磁盘已保存版本");
    else
      notify(
        "本机助手未接收，请启动 pcblink connect 或等待上次生成结束再点击",
        "warn",
        8,
      );
  } catch (err) {
    notify(err.message, "error");
  } finally {
    reading = false;
  }
}
