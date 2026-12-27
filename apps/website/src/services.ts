export type ServiceId = 'airtime' | 'data' | 'electricity' | 'tv';

export interface Service {
  id: ServiceId;
  label: string;
  /** Who can be paid, as listed on the page. */
  billers: string;
  /** What the phone demo shows. Accounts and prices are samples. */
  demo: {
    biller: string;
    accountLabel: string;
    account: string;
    options: { name?: string; amount: number }[];
    token?: string;
  };
}

export const services: Service[] = [
  {
    id: 'airtime',
    label: 'Airtime',
    billers: 'MTN, Airtel, Glo and 9mobile',
    demo: {
      biller: 'MTN airtime',
      accountLabel: 'Phone number',
      account: '0803 555 0142',
      options: [{ amount: 500 }, { amount: 1000 }, { amount: 2000 }],
    },
  },
  {
    id: 'data',
    label: 'Data',
    billers: 'Daily, weekly and monthly bundles on every network',
    demo: {
      biller: 'MTN data',
      accountLabel: 'Phone number',
      account: '0803 555 0142',
      options: [
        { name: '1GB, 1 day', amount: 350 },
        { name: '6GB, 30 days', amount: 3000 },
        { name: '20GB, 30 days', amount: 7500 },
      ],
    },
  },
  {
    id: 'electricity',
    label: 'Electricity',
    billers: 'Prepaid tokens and postpaid bills, including Ikeja, Eko, Abuja and Port Harcourt',
    demo: {
      biller: 'Ikeja Electric',
      accountLabel: 'Meter number',
      account: '4500 5550 142',
      options: [{ amount: 5000 }, { amount: 10000 }, { amount: 20000 }],
      token: '4821 0937 5516 2048 7733',
    },
  },
  {
    id: 'tv',
    label: 'Cable TV',
    billers: 'DStv, GOtv and StarTimes',
    demo: {
      biller: 'DStv',
      accountLabel: 'Smartcard number',
      account: '7055 5501 42',
      options: [
        { name: 'Padi', amount: 4400 },
        { name: 'Yanga', amount: 6000 },
        { name: 'Confam', amount: 11000 },
      ],
    },
  },
];

export const naira = (amount: number) => `₦${amount.toLocaleString('en-NG')}`;
