import { cache } from "react";
import { readPublishedPage } from "@/lib/publish/page";
import { getServerDeps } from "@/lib/server/runtime";

/** The public page and its metadata share a read for this request, including an outage. */
export const load = cache((rawHost: string) => readPublishedPage(getServerDeps(), rawHost));
