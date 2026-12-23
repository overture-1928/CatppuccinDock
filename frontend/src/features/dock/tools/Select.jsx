export function Select({ label, items, value, set, empty }) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value || ""} onChange={(e) => set(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {items.map((v) =>
          typeof v === "string" ? (
            <option key={v}>{v}</option>
          ) : (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ),
        )}
      </select>
    </label>
  );
}
