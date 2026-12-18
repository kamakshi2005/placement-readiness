// Phase 9: an HR guide card (what the question checks, a structure, a good and a weak example about a FICTIONAL
// student, common mistakes, the honesty rule). Dark panel like lessons and topic cards.
import { DarkPanel, Pill } from './ui/index.jsx';

function Label({ children }) {
  return <p className="text-xs font-semibold uppercase tracking-wide text-ondark-2">{children}</p>;
}

function Example({ label, ex }) {
  if (!ex) return null;
  return (
    <div className="rounded-btn bg-masala-inner px-3 py-2.5">
      <Label>{label}</Label>
      {ex.student && <p className="mt-1 text-[13px] text-ondark-2">{ex.student}</p>}
      {ex.question && <p className="mt-1 text-sm italic text-ondark">“{ex.question}”</p>}
      <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ondark">{ex.answer}</p>
      {ex.why?.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[13px] text-ondark-2">
          {ex.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function HrCard({ name, card, draft }) {
  if (!card) return null;
  return (
    <DarkPanel className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-ondark-2">HR guide</span>
        {draft && <Pill tone="dark">Draft: still being reviewed</Pill>}
      </div>
      <h2 className="text-2xl text-ondark">{card.title || name}</h2>
      {card.checking && (
        <div>
          <Label>What the interviewer is checking</Label>
          <p className="mt-1 text-sm leading-relaxed text-ondark">{card.checking}</p>
        </div>
      )}
      {card.structure && (
        <div>
          <Label>A structure that works{card.structure.name ? `: ${card.structure.name}` : ''}</Label>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-ondark">
            {card.structure.steps.map((s) => (
              <li key={s.label}>
                <span className="font-semibold">{s.label}:</span> {s.text}
              </li>
            ))}
          </ol>
          {card.structure.tip && <p className="mt-1.5 text-[13px] text-ondark-2">{card.structure.tip}</p>}
        </div>
      )}
      <Example label="A good answer (fictional student)" ex={card.good} />
      <Example label="A weaker answer" ex={card.weak} />
      {card.practical?.length > 0 && (
        <div>
          <Label>Practical questions</Label>
          <ul className="mt-1 space-y-1.5 text-sm text-ondark">
            {card.practical.map((p) => (
              <li key={p.question}>
                <span className="font-semibold">{p.question}</span> {p.how}
              </li>
            ))}
          </ul>
        </div>
      )}
      {card.mistakes?.length > 0 && (
        <div>
          <Label>Common mistakes</Label>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ondark">
            {card.mistakes.map((m) => (
              <li key={typeof m === 'string' ? m : m.text}>{typeof m === 'string' ? m : m.text}</li>
            ))}
          </ul>
        </div>
      )}
      {card.honesty && (
        <div>
          <Label>Be honest</Label>
          <p className="mt-1 text-sm leading-relaxed text-ondark">{card.honesty}</p>
        </div>
      )}
      {card.simpler?.text && (
        <details className="text-sm text-ondark">
          <summary className="cursor-pointer text-ondark-2">In simple words</summary>
          <p className="mt-1 leading-relaxed">{card.simpler.text}</p>
          {card.simpler.example && <p className="mt-1 text-ondark-2">{card.simpler.example}</p>}
        </details>
      )}
      <p className="text-[13px] text-ondark-2">The examples are about made-up students. Use the structure with your own real experience, not their words.</p>
    </DarkPanel>
  );
}
