import { current } from "./current.js";
export function activate() {}
async function open(publish) {
  try {
    const board = publish ? await current(eda) : null;
    const request = { board, at: Date.now() };
    // The panel is a separate extension context. It consumes each click once.
    if (
      !(await eda.sys_Storage.setExtensionUserConfig(
        "scan.request.08",
        request,
      ))
    )
      throw Error("无法记录当前板，请重试");
    const id = "pcblink-scan-08";
    if (
      !(await eda.sys_IFrame.openIFrame("/iframe/scan.html", 780, 640, id, {
        title: "PCBLink · 扫码焊接",
      }))
    )
      await eda.sys_IFrame.showIFrame(id);
  } catch (e) {
    eda.sys_Message.showToastMessage("PCBLink · " + e.message, "error", 8);
  }
}
export const startShare = () => open(true);
export const setup = () => open(false);
