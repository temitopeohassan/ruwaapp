# Ruwa website

The public landing page, built with React and Vite.

```bash
pnpm --filter @ruwa/website dev      # http://localhost:5173
pnpm --filter @ruwa/website build    # static files in apps/website/dist
```

`dist` is plain static files, so any static host can serve it.

## At launch

Fill in `src/site.ts`. With no store links the page says the app is on its way; once one is set, it shows download buttons instead. The contact email appears in the footer when set.

Also update the text in `src/App.tsx` that depends on the bank partner: adding money, and transfers to bank accounts with their planned fees.

The fees repeat `withdrawalFee` in `apps/api/src/services/money.ts`. Change both together.
