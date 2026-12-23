import {createElement} from "react";
import {createRoot} from "react-dom/client";
import {ConfirmDialog} from "./ConfirmDialog";

// A dialog opened outside React must also work over an existing modal.
// Backdrop, Escape and the close button never approve an action.
function present(message, mode, expected) {
  return new Promise(resolve=>{
    const host=document.body.appendChild(document.createElement("div"));
    const root=createRoot(host);
    function finish(accepted, input) {
      root.unmount();
      host.remove();
      if (mode==="type") resolve(accepted && input===expected ? input : null);
      else resolve(accepted);
    }
    root.render(createElement(ConfirmDialog,{message, mode, expected, finish}));
  });
}

export const ask = message => present(message, "confirm");
export const inform = message => present(message, "notice");
export function confirmText(message, expected) {
  if (typeof expected !== "string" || !expected.trim()) return Promise.resolve(null);
  return present(message, "type", expected);
}
