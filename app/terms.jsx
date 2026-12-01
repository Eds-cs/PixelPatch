// app/terms.jsx — Terms of Service. Anyone can read it (see BROWSABLE_SCREENS).
// The text lives in lib/policies/client.js; sign-in and sign-up show the same
// text in a pop-up.
import PolicyPage from "../components/PolicyPage";
import { TERMS } from "../lib/policies/client";

export default function Terms() {
  return <PolicyPage {...TERMS} />;
}
