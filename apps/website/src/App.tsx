import { useState } from 'react';
import { Icon } from './components/Icon';
import { Logo, RuwaR } from './components/Logo';
import { PhoneDemo, type DemoRequest } from './components/PhoneDemo';
import { services, type ServiceId } from './services';
import { isLive, site } from './site';

const links = [
  ['#bills', 'Bills'],
  ['#fees', 'Fees'],
  ['#safety', 'Safety'],
  ['#dollars', 'Dollar savings'],
  ['#questions', 'Questions'],
] as const;

const fees = [
  ['To another Ruwa user', 'Free'],
  ['To a bank, up to ₦5,000', '₦10'],
  ['To a bank, up to ₦50,000', '₦25'],
  ['To a bank, above ₦50,000', '₦50'],
] as const;

const questions = [
  [
    'What do I need to sign up?',
    'A Nigerian phone number, your BVN and a bank account linked to it. We text you a code to confirm the number, then check that the BVN matches your name.',
  ],
  [
    'How will I add money?',
    'By bank transfer into your Ruwa wallet. We are still choosing the partner that will handle money coming in and going out to banks, so this will not be switched on until that is settled.',
  ],
  [
    'Why does Ruwa ask for my BVN?',
    'It confirms that the wallet belongs to you, and it stops someone else opening one in your name.',
  ],
  ['Can I use Ruwa outside Nigeria?', 'Not at first. Sign-up needs a Nigerian phone number, and the bills are Nigerian ones.'],
] as const;

export function App() {
  const [request, setRequest] = useState<DemoRequest | null>(null);

  const tryBill = (id: ServiceId) => {
    setRequest({ id, nonce: Date.now() });
    document.getElementById('demo')?.scrollIntoView({ block: 'center' });
  };

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="hero">
        <svg className="hero-mark" viewBox="216 207 574 608" aria-hidden="true">
          <RuwaR />
        </svg>
        <header className="wrap nav">
          <a href="#main" aria-label="Ruwa, top of page">
            <Logo />
          </a>
          <nav aria-label="Main">
            {links.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </nav>
          <a className="button button-small" href="#get">
            {isLive ? 'Get the app' : 'Launch status'}
          </a>
        </header>
        <main id="main" className="wrap hero-grid">
          <div className="hero-copy">
            <h1>Pay every bill from one naira wallet</h1>
            <p>
              Buy airtime and data, top up your meter, renew your TV, and send money to other Ruwa users for free.
              {!isLive && ' The app is on its way to Android and iPhone.'}
            </p>
            <button className="button" onClick={() => tryBill('electricity')}>
              Try paying a bill
            </button>
          </div>
          <PhoneDemo request={request} />
        </main>
      </div>

      <section id="bills" className="wrap section">
        <h2>What you can pay for</h2>
        <ul className="bills">
          {services.map((s) => (
            <li key={s.id}>
              <button onClick={() => tryBill(s.id)}>
                <Icon name={s.id} />
                <strong>{s.label}</strong>
                <span>{s.billers}</span>
                <em>Try it</em>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="deep">
        <div className="wrap split">
          <div className="paper" role="img" aria-label="Sample Ruwa receipt for an electricity payment, with the meter token printed on it">
            <Logo />
            <b className="paper-amount">₦10,000</b>
            <p>Ikeja Electric, prepaid</p>
            <dl>
              <dt>Meter number</dt>
              <dd>4500 5550 142</dd>
              <dt>Status</dt>
              <dd>Paid</dd>
            </dl>
            <p className="paper-label">Token</p>
            <p className="paper-token">
              4821 0937 <br />
              5516 2048 <br />
              7733
            </p>
          </div>
          <div className="copy">
            <h2>Your meter token stays on the receipt</h2>
            <p>No more searching old texts while the light is out. Open the payment in Activity and the token is there, however long ago you bought it.</p>
            <p>If a payment fails, the money goes back to your wallet. If a biller is slow to answer, you see the payment as pending until it is settled.</p>
          </div>
        </div>
      </section>

      <section id="fees" className="wrap section fees">
        <div className="copy">
          <h2>Sending to a Ruwa user is free</h2>
          <p>All you need is their phone number, and the money arrives straight away.</p>
          <p>Transfers to bank accounts come later, once our banking partner is in place. These are the fees we plan to charge, and you will see the fee before you confirm.</p>
        </div>
        <table>
          <caption>Planned transfer fees</caption>
          <tbody>
            {fees.map(([what, fee]) => (
              <tr key={what}>
                <th scope="row">{what}</th>
                <td>{fee}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section id="safety" className="mint">
        <div className="wrap split">
          <div className="copy">
            <h2>No payment without your PIN</h2>
            <p>You enter it for every bill and every transfer, so an unlocked phone is not enough to spend your money.</p>
            <p>Before you send, Ruwa shows the name on the account, so you can check it is the right person.</p>
            <p>And when something looks wrong, you can message a person from inside the app.</p>
          </div>
          <figure className="chat">
            <p className="me">I paid for IKEDC prepaid but the token did not show on my meter.</p>
            <p className="them">
              <b>Joy from Ruwa</b>
              Sorry about that, Ada. Open Activity, tap the payment, and you will see it under Token. Enter it on your meter and it will load.
            </p>
            <figcaption>Sample conversation</figcaption>
          </figure>
        </div>
      </section>

      <section id="dollars" className="forest">
        <div className="wrap split">
          <div className="cards" aria-hidden="true">
            <div className="card card-usd">
              <span>Dollar savings</span>
              <b>$1,200</b>
            </div>
            <div className="card card-ngn">
              <span>Naira wallet</span>
              <b>₦338,075</b>
            </div>
          </div>
          <div className="copy">
            <h2>Dollar savings come next</h2>
            <p>After launch we plan to add a US dollar balance beside your naira wallet, so you can save in dollars and keep paying bills in naira.</p>
            <p>Later still, you will be able to borrow naira against those savings instead of selling them.</p>
          </div>
        </div>
      </section>

      <section id="questions" className="wrap section questions">
        <h2>Questions</h2>
        <div>
          {questions.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section id="get" className="get">
        <div className="wrap">
          <h2>{isLive ? 'Get Ruwa on your phone' : 'Ruwa is coming to Android and iPhone'}</h2>
          {isLive ? (
            <div className="stores">
              {site.playStoreUrl && (
                <a className="button" href={site.playStoreUrl}>
                  Download for Android
                </a>
              )}
              {site.appStoreUrl && (
                <a className="button" href={site.appStoreUrl}>
                  Download for iPhone
                </a>
              )}
            </div>
          ) : (
            <p>The app is built and being tested. Download links will appear here on launch day.</p>
          )}
        </div>
      </section>

      <footer>
        <div className="wrap">
          <Logo />
          <nav aria-label="Footer">
            {links.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
            {site.contactEmail && <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>}
          </nav>
          <small>© {new Date().getFullYear()} Ruwa</small>
        </div>
      </footer>
    </>
  );
}
