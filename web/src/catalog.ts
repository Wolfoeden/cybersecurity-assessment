import { language } from "./locale";
import { catalogLabel } from "../shared/catalogEnglish";

// Call at the point of display, never when creating an answer or editing a case.
export function catalog(text: string | null | undefined): string {
  return catalogLabel(text, language());
}
