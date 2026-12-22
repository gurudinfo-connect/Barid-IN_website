# Payments and licences

1. In Razorpay, create live API keys. Put them in Render environment: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET.
2. Add a webhook in Razorpay: URL https://YOUR-SITE/api/pay/webhook, event payment.captured, and put its secret in RAZORPAY_WEBHOOK_SECRET.
3. Set LICENSE_PRIVATE_KEY (from Barid-IN_LICENSE_PRIVATE_KEY.txt). Keep it secret: anyone holding it can create licences. Never commit it.
4. Edit pricing.json to change prices, GST, the plan features and how many months a yearly plan charges. Prices are per agent per month, in rupees, before GST.
5. In the Razorpay dashboard, enable the methods you want (UPI, cards, netbanking). Apple Pay is only available on some Razorpay accounts; set APPLE_PAY_ENABLED=1 only if yours has it.
6. Paid orders and licence keys are listed at GET /api/admin/orders with header Authorization: Bearer <ADMIN_TOKEN>.
Payment buttons stay disabled (the page shows "Contact us") until the keys above are set. Netlify hosting does not run payments; use the Render Node server.
