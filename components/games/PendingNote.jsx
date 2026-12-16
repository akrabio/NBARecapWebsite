// Above an older night while the newest one's recaps are being written
// (they come in once a night, by about 09:30 Israel time).
export default function PendingNote({ count }) {
  return (
    <p className="mt-2 rounded-[10px] border px-3.5 py-2.5 text-sm text-body">
      <b className="text-ink">סיכומי הלילה ({count === 1 ? "משחק אחד" : `${count} משחקים`})</b> יעלו עד 09:30 בערך. בינתיים, הלילה הקודם:
    </p>
  );
}
