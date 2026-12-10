# LawSync – Frontend

The frontend for LawSync. It's the part users see and click. Frontend work covers how LawSync
looks, how easy it is to use, and how it talks to the backend APIs (Person 2) and the AI system
(Person 3).

## Running it

Nothing to install. Open `index.html` in any browser (double-click it).

![Login page](screenshot-desktop.png)

## Files

| File | What it is |
|------|------------|
| `index.html` | The login page's **structure**: headings, form, inputs, buttons |
| `style.css`  | The login page's **looks**: colours, spacing, layout, phone view |

Every line has comments explaining what it does. Read `index.html` first.

## Learning path

- [x] **Week 1 – HTML**: page structure, semantic tags, forms, labels, inputs (`index.html`)
- [ ] **Week 1–2 – CSS**: selectors, flexbox, variables, media queries (`style.css`)
- [ ] **Week 2 – JavaScript**: check the form before it's sent, show error messages
- [ ] **Week 3 – Talking to the backend**: use `fetch()` to send the login to Person 2's API
- [ ] **Week 3–4 – React**: rebuild the pages as reusable components
- [ ] **Week 4–5 – AI results**: show Person 3's AI-generated output on a results page

## Practice exercises (try these yourself)

1. Add a "Full name" field to make a **sign-up page** (`signup.html`) and link to it from
   "Create an account".
2. Add a `<footer>` with a copyright line at the bottom of the form panel.
3. Change `--gold` in `style.css` to another colour and see what changes.
4. Remove `required` from the email input, submit an empty form, and see what happens.
5. Open the browser's DevTools (F12), switch to phone view, and watch the brand panel disappear.

## Where the backend plugs in later

In `index.html`, the form currently has `action="#"` (it goes nowhere). Once Person 2 shares
the login endpoint (for example `POST /api/auth/login`), JavaScript will send the email and
password there and handle the reply (log in, or show "wrong password").
