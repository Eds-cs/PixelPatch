// lib/policies/client.js
// Terms of Service and Privacy Policy for everyone using PixelPatch. Shown in
// a pop-up on sign-in and sign-up (components/PolicyModal.jsx) and as the
// /terms and /privacy pages (kept as public links: Google's sign-in setup
// needs a privacy policy address). Update UPDATED when the text changes.
//
// This text was drafted for the project and has not been reviewed by a
// lawyer. Have it checked before launch.

const UPDATED = "December 1, 2026";

export const TERMS = {
  title: "Terms of Service",
  updated: UPDATED,
  intro:
    "These terms apply to everyone who uses PixelPatch, as a client or as a repair shop. By creating an account or registering a business you agree to them.",
  sections: [
    {
      heading: "What PixelPatch is",
      body: [
        "PixelPatch connects people in Zamboanga City with independent gadget repair shops. The shops, not PixelPatch, carry out the repairs and are responsible for their work.",
      ],
    },
    {
      heading: "Your account",
      body: [
        "You must be at least 18 years old to create a PixelPatch account.",
        "You must give accurate details when you sign up, including a valid email address and Philippine mobile number, and keep your password private. You are responsible for what happens under your account.",
        "PixelPatch currently serves Zamboanga City only. You need an address there, where you live or are staying, to request repairs.",
      ],
    },
    {
      heading: "Repair requests",
      body: [
        "A shop may accept or reject a request. Accepted requests are assessed, then quoted. Work only starts after you approve the quotation and pay. You may cancel before approving the quotation.",
        "Describe your device and its problem honestly. Back up your data before handing over a device; shops are not responsible for data loss.",
      ],
    },
    {
      heading: "Payments",
      body: [
        "Payments are processed by Xendit. A payment counts only once Xendit confirms it to PixelPatch, not when your browser returns from the payment page.",
        "You can pay online with an e-wallet (such as GCash or Maya), a debit or credit card, online banking, QR Ph, or cash at a payment outlet such as 7-Eleven. An outlet payment counts once the outlet's payment reaches Xendit. Where the shop allows it, the balance can also be paid in cash to the shop.",
      ],
    },
    {
      heading: "Business partners",
      body: [
        "Shops that register must give true business, location and payout details. Every shop and every service is reviewed by a PixelPatch administrator before clients can see it, and an application may be rejected.",
        "Shops must honour their published prices, quotations and warranties, and treat clients' devices and data with care.",
        "After approving a quotation, pay the deposit from your repair page. You can cancel until the deposit is paid; if it's still unpaid 3 days after you approve, the shop may withdraw the repair.",
      ],
    },
    {
      heading: "Reviews, chats and disputes",
      body: [
        "Keep messages and reviews honest and respectful. If a completed repair goes wrong, open a dispute so the shop can propose a refund or re-service.",
        "If your repair has a warranty and the problem comes back while it's active, ask for warranty service from the repair page. The shop has 2 open days to accept or decline. If it declines, you can ask PixelPatch to review within 7 days; if it doesn't answer, you can ask any time. Each repair can have up to 3 warranty claims. A warranty covers the shop's work and parts, not new damage, and usually ends in a free repair rather than a refund, because the shop has been paid by then.",
        "To protect you, phone numbers, email addresses, links and social media accounts are hidden in chats with shops, and shops' own phone numbers and emails aren't shown. Keep the conversation and the payment on PixelPatch: payments made outside it aren't covered by disputes or refunds.",
        "Each repair has its own chat. A shop may hand a repair's chat to the staff member working on it; messages from a shop always show who wrote them, by first name and role.",
      ],
    },
    {
      heading: "AI assistant",
      body: [
        "The AI assistant gives general troubleshooting suggestions. It can be wrong. Follow its advice at your own risk, and ask a repair shop when unsure.",
        "It only helps with phone, tablet, laptop and desktop problems, and only recommends verified PixelPatch shops. Each account can send up to 20 messages every 10 minutes and 100 a day.",
      ],
    },
    {
      heading: "Ending your account",
      body: [
        "You can delete your account at any time from Settings, once you have no repair, dispute or warranty claim in progress and 7 days have passed since your last repair was completed. Shop owners and shop staff must close their shop or leave it first.",
        "We may suspend accounts or shops that break these terms, give false information, or misuse the platform.",
      ],
    },
  ],
};

export const PRIVACY = {
  title: "Privacy Policy",
  updated: UPDATED,
  intro: "This explains what personal information PixelPatch collects, why, and who it is shared with.",
  sections: [
    {
      heading: "What we collect",
      body: [
        "Account details: your name, birthday (to confirm you are at least 18), email address, mobile number and password (stored only as a secure hash). If you sign up with Google, we receive your name, email address and profile photo from Google, and ask for your birthday, mobile number and barangay next.",
        "Addresses you add in Zamboanga City, the devices you register with their specifications and photos, your repair requests, quotations, payments, reviews, disputes and chat messages.",
        "For repair shops: business name, contact details, address, opening hours, services and payout account.",
      ],
    },
    {
      heading: "How we use it",
      body: [
        "To run your account, send verification and password-reset codes, pass your repair request and device details to the shop you choose, process payments and resolve disputes.",
        "Administrators use shop details to review and approve business registrations and services.",
      ],
    },
    {
      heading: "Who we share it with",
      body: [
        "The repair shop handling your request sees the details it needs: your name, device and problem description and, for pickup and on-site repairs, your address. For pickup and on-site repairs it also sees your phone number, from when it accepts the request until 3 days after the repair is completed, so it can call you to arrange the visit. Shops never see your email address. If the shop assigns your repair to a member of its staff, that person sees the same details for your repair, and the repair's chat if the shop hands it to them.",
        "Chat messages between you and a shop are checked automatically, and phone numbers, email addresses, links and social media accounts are hidden before they are saved.",
        "Service providers that help run PixelPatch: Xendit (payments), OpenAI (the AI assistant receives the recent messages of your chat with it, with personal details such as phone numbers, email addresses, passwords and PINs, account and ID numbers, street addresses and names removed, and OpenAI is asked not to store them; it never receives your account details), Google (if you sign in with Google) and our email provider.",
        "We do not sell your personal information.",
      ],
    },
    {
      heading: "Keeping it safe",
      body: [
        "Connections to PixelPatch are encrypted (HTTPS), passwords are hashed, and only you, the shop on your request and administrators can see your repair details.",
      ],
    },
    {
      heading: "Your choices",
      body: [
        "You can view and update your profile, addresses and devices in the app.",
        "You can delete your account from Settings. We then delete your name, email address, mobile number, birthday, photo, password, saved addresses and devices, and AI assistant chats. We keep your past repairs, payments, reviews, disputes, warranty claims and chat messages, because they are also the repair shops' records, but they no longer show your name (they show \"Deleted user\"), and we keep only the barangay and device model those repairs used. You can sign up again later with the same email address.",
        "Your chats with the AI assistant are saved to your account so you can come back to them. Deleting a chat from the assistant's history permanently deletes its messages. We keep only a count of how many assistant messages you sent and when (no message text), for the daily limit and to track costs.",
        "These rights follow the Philippine Data Privacy Act of 2012 (Republic Act No. 10173).",
      ],
    },
  ],
};
