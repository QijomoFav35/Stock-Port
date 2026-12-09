/**
 * Learn: short guides for people who have never owned a stock. Plain words, one idea per guide,
 * and each one ends with a button that does that thing on Stock Port.
 */
export type Guide = {
  slug: string;
  title: string;
  minutes: number;
  summary: string;
  level: "Beginner" | "Intermediate" | "Advanced";
  sections: { h: string; p: string[] }[];
  cta: { href: string; label: string };
};

export const GUIDES: Guide[] = [
  {
    slug: "what-is-a-stock",
    title: "What is a stock?",
    minutes: 3,
    level: "Beginner",
    summary: "A small piece of a company, and why its price moves.",
    sections: [
      {
        h: "A piece of a company",
        p: [
          "A company like Apple or Nvidia is split into millions of equal pieces called stocks. Buy one and you own a tiny slice of that company's value.",
          "When people expect the company to earn more, more of them want a piece, and the price goes up. When they expect less, the price goes down.",
        ],
      },
      {
        h: "How people make money with stocks",
        p: [
          "Price growth: you buy at one price and the stock is worth more later.",
          "Dividends: some companies pay part of their profit to holders every few months.",
          "Prices also fall. A stock can be worth less next year than today, so only put in money you can leave alone for a while.",
        ],
      },
      {
        h: "Where stocks trade",
        p: [
          "US stocks trade on exchanges like the NYSE and Nasdaq, on weekdays during market hours. Outside those hours, the official price stands still.",
        ],
      },
    ],
    cta: { href: "/markets", label: "See the stocks on Stock Port" },
  },
  {
    slug: "tokenized-stocks",
    title: "What is a tokenized stock?",
    minutes: 3,
    level: "Beginner",
    summary: "A token on Base that follows a real stock's price, around the clock.",
    sections: [
      {
        h: "A stock price you can hold in your wallet",
        p: [
          "A tokenized stock is a token on Base, like TSLAc or NVDAc, issued by Coinbase. The small c at the end tells you it is the Coinbase token.",
          "Behind each token, real stock is held in custody. The token's value follows that stock's price, so if Tesla goes up 5%, TSLAc should too.",
        ],
      },
      {
        h: "What makes it different",
        p: [
          "It lives in your own wallet, next to your USDC and ETH. You can send it, swap it, or use it in apps like Aave, any day of the week.",
          "Dividends are not paid out to you. They are reinvested, so each token slowly becomes worth a little more stock.",
          "It gives no shareholder or voting rights. You hold price exposure, not a seat at the company's meetings.",
        ],
      },
      {
        h: "Who can use them",
        p: ["Coinbase tokenized stocks are not available to people in the US, the UK or other restricted regions."],
      },
    ],
    cta: { href: "/markets", label: "Browse tokenized stocks" },
  },
  {
    slug: "buy-your-first-stock",
    title: "Buy your first stock on Base",
    minutes: 4,
    level: "Beginner",
    summary: "From USDC in your wallet to your first stock basket, from $1.",
    sections: [
      {
        h: "What you need",
        p: [
          "A wallet that works on Base, like Base Account, MetaMask, Rabby, Rainbow or Phantom.",
          "Some USDC on Base for the buy, and a little ETH on Base for gas (a few cents per transaction).",
        ],
      },
      {
        h: "Pick a basket, not a single bet",
        p: [
          "A basket spreads your money over several stocks, so one bad day for one company hurts less. Big 7 holds the seven largest US tech names. AI Bubble holds chips, models and the data layer.",
          "Type how much USDC to spend. Stock Port shows exactly what you will get and the most you could lose to price movement before you sign.",
        ],
      },
      {
        h: "What happens when you tap Buy",
        p: [
          "Your wallet asks you to approve exactly that amount of USDC, never an unlimited amount. Then the swap runs onchain and the stocks land in your wallet.",
          "You can check every transaction on Basescan. Nothing is held by Stock Port.",
        ],
      },
    ],
    cta: { href: "/baskets", label: "Buy your first basket" },
  },
  {
    slug: "earn-on-your-stocks",
    title: "Earn on what you hold",
    minutes: 3,
    level: "Intermediate",
    summary: "Put stocks you already hold to work on Aave instead of leaving them idle.",
    sections: [
      {
        h: "Lend, don't just hold",
        p: [
          "Aave is a lending market on Base. When you deposit your tokenized stocks there, they keep following the stock price, and Aave may pay a reward on top for supplying them.",
          "On Stock Port you do this on the Borrow page: pick the stock, enter how much to deposit and leave Borrow USDC at 0. No loan means no liquidation risk.",
          "The reward changes over time. Stock Port shows the live rate before you deposit, so you never have to guess.",
        ],
      },
      {
        h: "What stays the same",
        p: [
          "Your stocks still go up and down with the market. Earning is on top of that, not instead of it.",
          "You can withdraw them back to your wallet any time, as long as you have no loan that needs them.",
        ],
      },
    ],
    cta: { href: "/borrow", label: "Deposit your stocks" },
  },
  {
    slug: "borrow-without-selling",
    title: "Borrow without selling",
    minutes: 4,
    level: "Intermediate",
    summary: "Get USDC for a bill or a trade and keep your stocks.",
    sections: [
      {
        h: "Why borrow instead of sell",
        p: [
          "Selling ends your position. If the stock rises next month, you miss it. Borrowing lets you get USDC now and keep the stock.",
          "Your stocks sit on Aave as collateral. You pay interest on the USDC you borrow, and you can repay any time.",
        ],
      },
      {
        h: "Health: the one number to watch",
        p: [
          "Health compares what your stocks are worth to what you owe. Above 1 is safe. If it falls to 1, Aave sells some of your stocks to repay the loan. That is called liquidation.",
          "Stock Port won't open a loan below health 1.3, or 1.5 while the US market is closed, so you start with room to spare.",
        ],
      },
      {
        h: "Loan Guard",
        p: [
          "Turn on Loan Guard and set aside a small USDC reserve. If your health drops toward your trigger, the guard repays part of the loan from that reserve, before Aave would liquidate you.",
        ],
      },
    ],
    cta: { href: "/borrow", label: "Try a borrow" },
  },
  {
    slug: "weekends-and-the-monday-gap",
    title: "Weekends and the Monday gap",
    minutes: 3,
    level: "Advanced",
    summary: "Why prices can jump at the open, and how to stay safe over the weekend.",
    sections: [
      {
        h: "The market sleeps, the tokens don't",
        p: [
          "Tokenized stocks trade 24/7, but the US market is closed from Friday's close to Monday's open, and on holidays. During that time the official reference price stays at Friday's close.",
          "News still happens over the weekend. When the market opens on Monday, the price can jump straight to a new level. That jump is the Monday gap.",
        ],
      },
      {
        h: "What it means for you",
        p: [
          "If you only hold, a gap is just a price move, up or down.",
          "If you have a loan, a gap down can push your health under 1 before you can react. That is why Stock Port asks for a bigger cushion on weekends and why Loan Guard uses a stricter trigger while the market is closed.",
        ],
      },
    ],
    cta: { href: "/dashboard", label: "Check your loan" },
  },
  {
    slug: "risks-and-mistakes",
    title: "Risks and mistakes to avoid",
    minutes: 4,
    level: "Advanced",
    summary: "The common ways people lose money, and how to dodge them.",
    sections: [
      {
        h: "Mistakes we see most",
        p: [
          "Putting in money you need next month. Stocks can fall and stay down for a while.",
          "Going all in on one stock. A basket spreads the risk.",
          "Borrowing close to the limit. Leave room, and turn on Loan Guard.",
          "Approving unlimited spending for an app. Stock Port only asks for the exact amount, and you should expect that everywhere.",
        ],
      },
      {
        h: "Risks that come with tokenized stocks",
        p: [
          "Price risk: the stock can fall.",
          "Liquidity: some pools are small, so big buys can move the price. Stock Port caps slippage and shows it before you sign.",
          "Smart contract risk: apps and contracts can have bugs. Stock Port's contracts have no admin key and their code is public on Basescan.",
          "Rules: tokenized stocks are not available in the US, the UK or other restricted regions.",
        ],
      },
    ],
    cta: { href: "/docs#risks", label: "Read the full risks" },
  },
];

export const guideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug);
