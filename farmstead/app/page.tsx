import { Farmstead } from "../components/farmstead";
import { loadHelpArticles } from "./help-library";
export default async function Page() {
    const helpArticles = await loadHelpArticles();
    return <Farmstead helpArticles={helpArticles} />;
}
