// Shared layout for the login and sign-up pages (docs/design/login.html): a masala panel that explains the
// journey, and the form card. Stacks on phones.
import { Logo } from './ui/index.jsx';

export { Field } from './ui/index.jsx';

const ROUNDS = ['Resume analysis', 'Aptitude, with formulas explained simply', 'Technical — learn first, then answer', 'HR, including salary questions'];

export function AuthCard({ title, subtitle, children }) {
  return (
    <div className="flex min-h-screen flex-wrap bg-flour">
      <section className="flex flex-[1_1_480px] flex-col justify-between gap-10 bg-masala px-6 py-10 text-ondark sm:px-16 sm:py-14">
        <Logo light className="text-2xl" />
        <div className="flex max-w-md flex-col gap-4">
          <h1 className="text-4xl leading-tight text-ondark sm:text-5xl">Get placement-ready, one round at a time.</h1>
          <p className="text-lg text-ondark-2">
            Learn what you're missing, practise it, and see honestly where you stand — with a range, not a guess.
          </p>
        </div>
        <ol className="flex flex-col gap-3">
          {ROUNDS.map((r, i) => (
            <li key={r} className="flex items-center gap-3">
              <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-masala-inner text-[13px]">{i + 1}</span>
              {r}
            </li>
          ))}
        </ol>
      </section>
      <main className="flex flex-[1_1_480px] items-center justify-center px-4 py-10 sm:px-16 sm:py-14">
        <div className="flex w-full max-w-[400px] flex-col gap-5 rounded-[24px] border border-line bg-card p-7 sm:p-9">
          <div>
            <h2 className="text-3xl">{title}</h2>
            {subtitle && <p className="mt-1 text-ash">{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

/** "──── or log in ────" */
export function Divider({ children }) {
  return (
    <div className="flex items-center gap-3 text-[13px] text-ash">
      <span className="h-px flex-1 bg-line" />
      {children}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
