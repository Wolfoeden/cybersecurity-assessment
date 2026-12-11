import type { FastifyRequest } from "fastify";
import { catalogLabel, type CatalogLanguage } from "../shared/catalogEnglish.ts";

// Read once for a new release. Requests for an existing report always use
// the stored bytes, regardless of the viewer's current interface language.
export function reportLanguage(req: FastifyRequest): CatalogLanguage {
  return req.headers["x-portal-language"] === "en" ? "en" : "de";
}

export function reportText(language: CatalogLanguage) {
  return {
    t: (de: string, en: string) => language === "en" ? en : de,
    label: (value: string | undefined) => catalogLabel(value, language),
    date: (value: string) => new Intl.DateTimeFormat(language === "en" ? "en-GB" : "de-DE", {
      dateStyle: "long",
      timeZone: "Europe/Berlin",
    }).format(new Date(value)),
  };
}
