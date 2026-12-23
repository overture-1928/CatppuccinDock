import { useRef, useState } from "react";
import { FileChoice } from "../../shared/ui/FileChoice";
import { useApp } from "./kit";

// Only offer "clear file" while the editor still contains the loaded data.
export function LocalFile({ label, accept, value, read, clear, formats }) {
  const { notify, compact } = useApp();
  const [loaded, setLoaded] = useState(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const name = loaded?.value === value ? loaded?.name : "";
  async function choose(files) {
    if (pending.current || !files.length) return;
    if (files.length !== 1) return notify("파일을 하나씩 열어 주세요.", true);
    const file = files[0];
    pending.current = true;
    setBusy(true);
    try {
      const next = await read(file);
      setLoaded({ name: file.name, value: next });
      notify("");
    } catch (error) {
      notify(error.message, true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <FileChoice {...{label, name, busy, compact, formats, choose, accept}}
    clear={() => { clear(); setLoaded(null); notify(""); }} />;
}
