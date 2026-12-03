# UPAHAR Cross-Panel Playwright E2E Test Suite

Automated end-to-end tests covering **Customer**, **Admin**, **Vendor/Kitchen**, **Rider**, and the **Centralized Backend**.

## Setup

```bash
cd e2e
npm install
npx playwright install chromium
```

Copy `.env.example` to `.env` and set your local or staging URLs:
- `CUSTOMER_URL`
- `ADMIN_URL`
- `VENDOR_URL`
- `RIDER_URL`
- `DEVELOPER_URL`
- `BACKEND_URL`

## Run Tests

```bash
# Run all E2E tests headless
npm test

# Run with visible browser
npm run test:headed

# Open HTML test report
npm run report
```
