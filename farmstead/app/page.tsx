import { Alkiopolis } from "../components/alkiopolis";
import { loadHelpArticles } from "./help-library";
export default async function Page() {
    const helpArticles = await loadHelpArticles();
    return <Alkiopolis helpArticles={helpArticles} />;
}
