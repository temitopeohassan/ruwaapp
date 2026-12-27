import { useEffect, useRef, useState } from 'react';
import { naira, services, type Service, type ServiceId } from '../services';
import { Icon, type IconName } from './Icon';

interface Entry {
  icon: IconName;
  title: string;
  when: string;
  amount: number;
}

type Step = 'home' | 'amount' | 'pin' | 'receipt';

const OPENING_BALANCE = 338075;
const OPENING_ACTIVITY: Entry[] = [
  { icon: 'in', title: 'From Chiamaka', when: 'Today', amount: 15000 },
  { icon: 'electricity', title: 'Ikeja Electric', when: 'Yesterday', amount: -10000 },
  { icon: 'tv', title: 'DStv Confam', when: 'Monday', amount: -11000 },
];
const PIN_LENGTH = 4;

/** Set `nonce` to a new value each time so picking the same bill twice still opens it. */
export interface DemoRequest {
  id: ServiceId;
  nonce: number;
}

export function PhoneDemo({ request }: { request: DemoRequest | null }) {
  const [step, setStep] = useState<Step>('home');
  const [service, setService] = useState<Service>(services[0]!);
  const [choice, setChoice] = useState(1);
  const [pin, setPin] = useState('');
  const [balance, setBalance] = useState(OPENING_BALANCE);
  const [activity, setActivity] = useState(OPENING_ACTIVITY);
  const title = useRef<HTMLHeadingElement>(null);
  const touched = useRef(false);

  const { demo } = service;
  const option = demo.options[choice]!;
  const affordable = option.amount <= balance;

  const go = (next: Step) => {
    touched.current = true;
    setPin('');
    setStep(next);
  };

  const open = (id: ServiceId) => {
    setService(services.find((s) => s.id === id)!);
    setChoice(1);
    go('amount');
  };

  useEffect(() => {
    if (request) open(request.id);
  }, [request]);

  // Move focus with the screen, but never on first load.
  useEffect(() => {
    if (touched.current) title.current?.focus({ preventScroll: true });
  }, [step, service]);

  const press = (digit: string) => {
    if (pin.length >= PIN_LENGTH) return;
    const next = pin + digit;
    if (next.length < PIN_LENGTH) {
      setPin(next);
      return;
    }
    const name = option.name ? `${demo.biller} ${option.name}` : demo.biller;
    setBalance(balance - option.amount);
    setActivity([{ icon: service.id, title: name, when: 'Just now', amount: -option.amount }, ...activity]);
    go('receipt');
  };

  return (
    <div className="phone" id="demo" role="group" aria-label="Interactive preview of the Ruwa app">
      <div className="screen" key={step}>
        {step === 'home' && (
          <>
            <h2 className="screen-title" ref={title} tabIndex={-1}>
              Good morning, Ada
            </h2>
            <div className="wallet">
              <span>Naira wallet</span>
              <strong>{naira(balance)}</strong>
              <span>Sample account</span>
            </div>
            <p className="hint">Pick a bill to pay</p>
            <div className="tiles">
              {services.map((s) => (
                <button key={s.id} onClick={() => open(s.id)}>
                  <span className="tile">
                    <Icon name={s.id} />
                  </span>
                  {s.label}
                </button>
              ))}
            </div>
            <h3>Recent activity</h3>
            <ul className="activity">
              {activity.slice(0, 3).map((a, i) => (
                <li key={activity.length - i}>
                  <span className={a.amount > 0 ? 'dot dot-in' : 'dot'}>
                    <Icon name={a.icon} />
                  </span>
                  <span className="activity-name">
                    <b>{a.title}</b>
                    <small>{a.when}</small>
                  </span>
                  <span className={a.amount > 0 ? 'amount-in' : undefined}>
                    {a.amount > 0 ? '+' : '−'}
                    {naira(Math.abs(a.amount))}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        {step === 'amount' && (
          <>
            <Header title={demo.biller} back={() => go('home')} titleRef={title} />
            <div className="field">
              <small>{demo.accountLabel}</small>
              {demo.account}
            </div>
            <fieldset className="options">
              <legend>{demo.options[0]!.name ? 'Choose a plan' : 'Choose an amount'}</legend>
              {demo.options.map((o, i) => (
                <label key={o.amount}>
                  <input type="radio" name="option" checked={choice === i} onChange={() => setChoice(i)} />
                  <span>{o.name ?? naira(o.amount)}</span>
                  {o.name && <b>{naira(o.amount)}</b>}
                </label>
              ))}
            </fieldset>
            <p className="available">
              {affordable ? `Available: ${naira(balance)}` : `You have ${naira(balance)}. Choose a smaller amount.`}
            </p>
            <button className="pay" disabled={!affordable} onClick={() => go('pin')}>
              Pay {naira(option.amount)}
            </button>
          </>
        )}

        {step === 'pin' && (
          <>
            <Header title="Enter your PIN" back={() => go('amount')} titleRef={title} />
            <p className="pin-note">
              {naira(option.amount)} to {demo.biller}
              <small>Any four digits work in this preview</small>
            </p>
            <div className="pin" role="status" aria-label={`${pin.length} of ${PIN_LENGTH} digits entered`}>
              {Array.from({ length: PIN_LENGTH }, (_, i) => (
                <i key={i} className={i < pin.length ? 'on' : undefined} />
              ))}
            </div>
            <div className="keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0'].map((d) =>
                d ? (
                  <button key={d} onClick={() => press(d)}>
                    {d}
                  </button>
                ) : (
                  <span key="gap" />
                ),
              )}
              <button aria-label="Delete last digit" onClick={() => setPin(pin.slice(0, -1))}>
                <Icon name="erase" />
              </button>
            </div>
          </>
        )}

        {step === 'receipt' && (
          <>
            <div className="paid">
              <span className="tick">
                <Icon name="check" />
              </span>
              <h2 className="screen-title" ref={title} tabIndex={-1}>
                {naira(option.amount)} paid
              </h2>
            </div>
            <dl className="receipt-rows">
              <dt>To</dt>
              <dd>{demo.biller}</dd>
              {option.name && (
                <>
                  <dt>Plan</dt>
                  <dd>{option.name}</dd>
                </>
              )}
              <dt>{demo.accountLabel}</dt>
              <dd>{demo.account}</dd>
              <dt>New balance</dt>
              <dd>{naira(balance)}</dd>
            </dl>
            {demo.token && (
              <div className="token">
                <small>Meter token</small>
                {demo.token}
              </div>
            )}
            <button className="pay" onClick={() => go('home')}>
              Done
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Header(props: { title: string; back: () => void; titleRef: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="screen-head">
      <button aria-label="Back" onClick={props.back}>
        <Icon name="back" />
      </button>
      <h2 className="screen-title" ref={props.titleRef} tabIndex={-1}>
        {props.title}
      </h2>
    </div>
  );
}
