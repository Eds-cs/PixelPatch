// app/privacy.jsx — Privacy Policy. Anyone can read it (see BROWSABLE_SCREENS).
// The text lives in lib/policies/client.js; sign-in and sign-up show the same
// text in a pop-up.
import PolicyPage from "../components/PolicyPage";
import { PRIVACY } from "../lib/policies/client";

export default function Privacy() {
  return <PolicyPage {...PRIVACY} />;
}
