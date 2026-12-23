import { useLayoutEffect, useRef } from "react";
import { Check, GitMerge, RotateCw } from "lucide-react";
import { applyChoices } from "./recordChanges";
import "./editReview.css";

const display = (value) => (value == null || value === "" ? "(비어 있음)" : String(value));
export function EditReview({ review, apply, choose }) {
  const choices = review.choices ?? {};
  const values = applyChoices(review, choices);
  const heading = useRef(null);
  useLayoutEffect(() => {
    heading.current.focus();
  }, []);
  return (
    <section className="edit-review" aria-label="동시 편집 검토">
      <h3 ref={heading} tabIndex={-1}>
        <GitMerge size={16} />
        다른 화면에서 먼저 저장했습니다
      </h3>
      {review.deleted ? (
        <p>
          이 항목은 삭제됐습니다. 지금 입력한 내용으로 새 항목을 만들 수 있습니다. 이전 항목은 복원되지
          않습니다.
        </p>
      ) : (
        <>
          <p>
            {review.conflicts.length
              ? "양쪽에서 바꾼 항목마다 유지할 값을 선택하세요."
              : "다른 화면의 변경과 내 입력을 합쳐서 확인하세요."}{" "}
            아직 저장되지 않았습니다.
          </p>
          {!!review.adopted.length && (
            <div className="edit-adopted">
              <strong>함께 반영할 변경</strong>
              {review.adopted.map(({ id, label, value }) => (
                <div key={id}>
                  {label}
                  <span>{display(value)}</span>
                </div>
              ))}
            </div>
          )}
          {review.conflicts.map(({ id, label, mine, theirs, original }) => (
            <div key={id} role="group" aria-label={label + " 충돌"} className="edit-choice">
              <strong>{label}</strong>
              <details>
                <summary>편집 전 값 보기</summary>
                <span>{display(original)}</span>
              </details>
              {[
                ["mine", "내 입력", mine],
                ["theirs", "다른 화면", theirs],
              ].map(([side, name, value]) => (
                <button
                  key={side}
                  type="button"
                  aria-label={label + " " + name + " 선택"}
                  aria-pressed={choices[id] === side}
                  onClick={() => choose({ ...choices, [id]: side })}
                >
                  <b>
                    {name}
                    {choices[id] === side && <Check size={13} />}
                  </b>
                  <span>{display(value)}</span>
                </button>
              ))}
            </div>
          ))}
        </>
      )}
      <button type="button" disabled={!values} className="primary" onClick={() => apply(values)}>
        <RotateCw size={14} />
        {review.deleted ? "새 항목으로 전환" : "편집창에 반영"}
      </button>
    </section>
  );
}
