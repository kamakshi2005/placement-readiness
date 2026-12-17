// Phase 8: a short lesson for a technical skill (what / why / how / example / mistakes, checked links).
// kind 'simpler' = the re-teach: the same idea explained another way, step by step on one example.
// Dark panel like the aptitude topic cards (design rule: dark panels for readiness, topic cards, practise next).
import { DarkPanel, Pill } from './ui/index.jsx';

function Label({ children }) {
  return <p className="text-xs font-semibold uppercase tracking-wide text-ondark-2">{children}</p>;
}

export default function LessonCard({ lesson, kind = 'lesson' }) {
  if (!lesson) return null;
  const c = lesson.content;
  const simpler = kind === 'simpler';
  return (
    <DarkPanel className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-ondark-2">{simpler ? 'Explained another way' : 'Lesson'}</span>
        {lesson.note && <Pill tone="dark">{lesson.note}</Pill>}
      </div>
      <h2 className="text-2xl text-ondark">{lesson.name}</h2>

      {simpler ? (
        <>
          <p className="text-sm leading-relaxed text-ondark">{c.simpler.text}</p>
          {c.simpler.example && (
            <div className="rounded-btn bg-masala-inner px-3 py-2.5">
              <Label>Example</Label>
              <p className="mt-1 text-sm text-ondark">{c.simpler.example}</p>
            </div>
          )}
        </>
      ) : (
        <>
          <div>
            <Label>What it is</Label>
            <p className="mt-1 text-sm leading-relaxed text-ondark">{c.what}</p>
          </div>
          <div>
            <Label>Why it matters at work</Label>
            <p className="mt-1 text-sm leading-relaxed text-ondark">{c.why}</p>
          </div>
          <div>
            <Label>How it works</Label>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-ondark">
              {c.how.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ol>
          </div>
          {c.example?.text && (
            <div>
              <Label>Example</Label>
              {c.example.kind === 'code' ? (
                <pre className="mt-1 overflow-x-auto rounded-btn bg-masala-inner px-3 py-2.5 text-[13px] leading-snug text-ondark">
                  <code>{c.example.text}</code>
                </pre>
              ) : (
                <p className="mt-1 rounded-btn bg-masala-inner px-3 py-2.5 text-sm text-ondark">{c.example.text}</p>
              )}
            </div>
          )}
          {c.mistakes?.length > 0 && (
            <div>
              <Label>Common mistakes</Label>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ondark">
                {c.mistakes.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {lesson.links?.length > 0 && (
        <div>
          <Label>Read more</Label>
          <ul className="mt-1 space-y-1 text-sm">
            {lesson.links.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-ondark underline underline-offset-2 hover:no-underline">
                  {l.title || l.host}
                </a>{' '}
                <span className="text-[13px] text-ondark-2">· {l.host}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {lesson.backupModel && <p className="text-[13px] text-ondark-2">Written by a backup model because of high demand.</p>}
    </DarkPanel>
  );
}
