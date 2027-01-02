/**
 * Official event calendars for civic and convention centers along the
 * Milwaukee–Madison corridor.
 *
 * These venues publish consumer shows, expos, tournaments, concerts, and
 * community events that general library/city feeds often miss. Every event
 * keeps its official venue or organizer URL so times, tickets, and
 * accessibility details can be confirmed at the source.
 */

import * as cheerio from "cheerio";
import axios from "axios";
import { chicagoCalendarDate, type ScrapeSourceOutcome, type ScrapedEvent } from "./communityScraper";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/json,text/calendar;q=0.8,*/*;q=0.7",
  "Accept-Language": "en-US,en;q=0.9",
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

type NamedCivicSource = {
  sourceKey: string;
  sourceLabel: string;
  city: string;
  run: () => Promise<ScrapedEvent[]>;
};

async function fetchCalendar(url: string, accept?: string): Promise<string> {
  const response = await axios.get<string>(url, {
    headers: accept ? { ...HEADERS, Accept: accept } : HEADERS,
    timeout: 20_000,
    maxRedirects: 5,
    responseType: "text",
    transitional: { silentJSONParsing: true },
  });
  return typeof response.data === "string" ? response.data : JSON.stringify(response.data);
}

function normalText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function textFromHtml(raw: string | null | undefined): string {
  if (!raw) return "";
  return normalText(cheerio.load(`<div>${raw}</div>`)("div").first().text());
}

function looksFree(text: string | null | undefined): boolean {
  const withoutParking = normalText(text).toLowerCase().replace(/free parking/g, "");
  return /\bfree\b|no charge|no cost|complimentary|free admission|admission is free/.test(withoutParking);
}

/** Civic-center listings get a community category when the generic keyword rules fall through. */
function civicCategory(title: string): string {
  const t = title.toLowerCase();
  if (/\b(?:card show|home show|home expo|remodel|home improvement|boat show|gun show|wedding show|bridal)\b/.test(t)) return "community";
  if (/\b(?:concerts?|symphony|orchestra|choir|jazz|singer|duo)\b/.test(t)) return "live_music";
  if (/\b(?:dancefest|dance competition|feis|ballet|theater|theatre|art fair|modelers show|orchid quest|vintage fest|craft show|quilt show|comedy|improv)\b/.test(t)) return "arts";
  if (/\b(?:volleyball|basketball|baseball|football|soccer|hockey|golf|tennis|wrestl\w*|gymnast\w*|roller derby|bike swap|marathon|triathlon|ironman|indycar|racing|tournament|invitational|qualifier|\blovb\b|sports?|athlet\w*)\b/.test(t)) return "sports";
  if (/\b(?:beer|wine|cheese|food|tasting|culinary)\b/.test(t)) return "food";
  if (/\b(?:film|movie)\b/.test(t)) return "movies";
  if (/\b(?:farmers'? market|night market|makers market)\b/.test(t)) return "market";
  return "community";
}

function parseTime(raw: string | undefined): { hour: number; minute: number } | null {
  if (!raw) return null;
  const match = raw.match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  if (match[3].toLowerCase() === "p" && hour < 12) hour += 12;
  if (match[3].toLowerCase() === "a" && hour === 12) hour = 0;
  return { hour, minute };
}

function chicagoDate(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return chicagoCalendarDate(year, month, day, hour, minute);
}

function chicagoEndOfDay(year: number, month: number, day: number): Date {
  return chicagoCalendarDate(year, month, day, 23, 59);
}

function chicagoYearMonth(referenceDate: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "numeric",
  }).formatToParts(referenceDate);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

function localDayNumber(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(value("year"), value("month") - 1, value("day")) / 86_400_000;
}

function isStillUpcoming(event: ScrapedEvent, referenceDate: Date): boolean {
  const end = event.endDate ?? event.eventDate;
  return Boolean(end && end.getTime() >= referenceDate.getTime() - 6 * 60 * 60 * 1000);
}

function dedupeCivicEvents(events: ScrapedEvent[]): ScrapedEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => {
    const key = `${event.sourceName}|${event.title.toLowerCase()}|${event.eventDate?.toISOString() ?? ""}|${event.venueAddress ?? event.venueName ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function upcomingCivicEvents(events: ScrapedEvent[], referenceDate: Date, limit = 180): ScrapedEvent[] {
  return dedupeCivicEvents(events)
    .filter((event) => event.eventDate && isStillUpcoming(event, referenceDate))
    .sort((a, b) => (a.eventDate?.getTime() ?? 0) - (b.eventDate?.getTime() ?? 0))
    .slice(0, limit);
}

// ─── Wisconsin State Fair Park (West Allis) ─────────────────────────────────

type JsonLdEvent = {
  "@type"?: string | string[];
  name?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  url?: string;
  location?: {
    name?: string;
    address?: {
      streetAddress?: string;
      addressLocality?: string;
      addressRegion?: string;
      postalCode?: string;
    };
  };
};

function flattenJsonLd(value: unknown, out: JsonLdEvent[] = []): JsonLdEvent[] {
  if (Array.isArray(value)) {
    value.forEach((item) => flattenJsonLd(item, out));
  } else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record["@graph"]) flattenJsonLd(record["@graph"], out);
    if (record["@type"]) out.push(record as JsonLdEvent);
  }
  return out;
}

export function parseWisconsinStateFairParkEvents(html: string, referenceDate = new Date()): ScrapedEvent[] {
  const $ = cheerio.load(html);
  const events: ScrapedEvent[] = [];

  $('script[type="application/ld+json"]').each((_, script) => {
    try {
      const parsed = JSON.parse($(script).text()) as unknown;
      for (const event of flattenJsonLd(parsed)) {
        const types = Array.isArray(event["@type"]) ? event["@type"] : [event["@type"]];
        if (!types.some((type) => type === "Event") || !event.name || !event.startDate) continue;
        const eventDate = new Date(event.startDate);
        const endDate = event.endDate ? new Date(event.endDate) : null;
        if (Number.isNaN(eventDate.getTime())) continue;
        const title = textFromHtml(event.name);
        const description = textFromHtml(event.description);
        const address = event.location?.address;
        const locality = address?.addressLocality?.trim() || "West Allis";
        const state = address?.addressRegion?.trim() || "WI";
        const venueName = event.location?.name?.trim() || "Wisconsin State Fair Park";
        const fullVenueName = /wisconsin state fair park/i.test(venueName)
          ? venueName
          : `${venueName} at Wisconsin State Fair Park`;
        const street = address?.streetAddress?.trim();
        const venueAddress = street ? `${street}, ${locality}, ${state} ${address?.postalCode ?? ""}`.trim() : null;
        events.push({
          title,
          description: description.slice(0, 1000) || null,
          eventDate,
          endDate: endDate && !Number.isNaN(endDate.getTime()) ? endDate : null,
          venueName: fullVenueName,
          venueAddress,
          venueCity: `${locality}, ${state}`,
          category: civicCategory(title),
          sourceUrl: event.url || "https://wistatefair.com/wsfp/events/",
          sourceName: "Wisconsin State Fair Park",
          isFree: looksFree(description),
          isOnCampus: false,
        });
      }
    } catch {
      // A malformed third-party JSON-LD block must not take down the whole calendar.
    }
  });

  return upcomingCivicEvents(events, referenceDate);
}

export async function scrapeWisconsinStateFairPark(): Promise<ScrapedEvent[]> {
  return parseWisconsinStateFairParkEvents(await fetchCalendar("https://wistatefair.com/wsfp/events/"));
}

// ─── ICS helpers (Baird Center publishes a public calendar feed) ────────────

function unfoldIcs(ics: string): string[] {
  return ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
}

function decodeIcsValue(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

const CP1252_BYTES: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89,
  "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95,
  "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/** Some calendar feeds serve UTF-8 that was decoded as Windows-1252 upstream. */
function repairMojibake(value: string): string {
  const bytes: number[] = [];
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) bytes.push(code);
    else if (CP1252_BYTES[character] !== undefined) bytes.push(CP1252_BYTES[character]);
    else return value;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return value;
  }
}

type IcsProperty = { name: string; params: string; value: string };

function icsProperties(lines: string[]): IcsProperty[] {
  return lines.flatMap((line) => {
    const colon = line.indexOf(":");
    if (colon <= 0) return [];
    const head = line.slice(0, colon);
    const semicolon = head.indexOf(";");
    return [{
      name: (semicolon === -1 ? head : head.slice(0, semicolon)).toUpperCase(),
      params: semicolon === -1 ? "" : head.slice(semicolon + 1).toUpperCase(),
      value: line.slice(colon + 1),
    }];
  });
}

function parseIcsDate(property: IcsProperty | undefined): Date | null {
  if (!property) return null;
  const value = property.value.trim();
  const dateOnly = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) return chicagoDate(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  const dateTime = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (!dateTime) return null;
  const [, year, month, day, hour, minute, , utc] = dateTime;
  return utc === "Z"
    ? new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)))
    : chicagoDate(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
}

export function parseBairdCenterIcs(ics: string, referenceDate = new Date()): ScrapedEvent[] {
  const blocks = ics.replace(/\r?\n/g, "\n").split("BEGIN:VEVENT").slice(1);
  const events: ScrapedEvent[] = [];
  for (const block of blocks) {
    const properties = icsProperties(unfoldIcs(block.split("END:VEVENT")[0]));
    const get = (name: string) => properties.find((property) => property.name === name);
    const startProperty = get("DTSTART");
    const start = parseIcsDate(startProperty);
    if (!start) continue;
    let end = parseIcsDate(get("DTEND"));
    const allDay = startProperty?.params.includes("VALUE=DATE") ?? false;
    if (allDay && end) end = new Date(end.getTime() - 60_000);
    if (end && end.getTime() <= start.getTime()) end = null;
    const title = normalText(decodeIcsValue(repairMojibake(get("SUMMARY")?.value ?? "")));
    if (!title) continue;
    const description = normalText(decodeIcsValue(repairMojibake(get("DESCRIPTION")?.value ?? "")));
    const url = get("URL")?.value.trim();
    events.push({
      title,
      description: description.slice(0, 1000) || null,
      eventDate: start,
      endDate: end,
      venueName: "Baird Center",
      venueAddress: "400 W. Wisconsin Ave, Milwaukee, WI 53203",
      venueCity: "Milwaukee, WI",
      category: civicCategory(title),
      sourceUrl: url || "https://bairdcenter.com/calendar/list/",
      sourceName: "Baird Center",
      isFree: looksFree(description),
      isOnCampus: false,
    });
  }
  return upcomingCivicEvents(events, referenceDate);
}

export async function scrapeBairdCenter(): Promise<ScrapedEvent[]> {
  return parseBairdCenterIcs(await fetchCalendar("https://bairdcenter.com/calendar/list/?ical=1", "text/calendar,*/*"));
}

// ─── Monona Terrace (Madison) ────────────────────────────────────────────────

export function parseMononaTerraceEvents(html: string, referenceDate = new Date()): ScrapedEvent[] {
  const $ = cheerio.load(html);
  const events: ScrapedEvent[] = [];

  $("article.single_event").each((_, article) => {
    const root = $(article);
    const title = normalText(root.find("h2").first().text());
    if (!title || title.length > 220) return;
    if (/will be closed|\bclosed for\b|maintenance days|^set-up\b/i.test(title)) return;
    const detailsText = normalText(root.find(".ev_description").text());
    if (/Event Type:\s*Private/i.test(detailsText)) return;

    const dateText = textFromHtml(root.find(".date").first().html()?.replace(/<br\s*\/?>/gi, " "));
    const dateMatches = [...dateText.matchAll(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})/g)];
    if (dateMatches.length === 0) return;
    const first = dateMatches[0];
    const startMonth = MONTHS.indexOf(first[1].slice(0, 3).toLowerCase());
    if (startMonth < 0) return;
    const startYear = Number(first[3]);
    const startDay = Number(first[2]);
    const last = dateMatches[dateMatches.length - 1];
    const endMonth = MONTHS.indexOf(last[1].slice(0, 3).toLowerCase());
    const endYear = Number(last[3]);
    const endDay = Number(last[2]);

    const hours = normalText(root.find(".hours").first().text());
    const times = [...hours.matchAll(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/gi)].map((match) => parseTime(match[0]));
    const startTime = times[0] ?? { hour: 0, minute: 0 };
    const endTime = times[1] ?? null;
    const eventDate = chicagoDate(startYear, startMonth, startDay, startTime.hour, startTime.minute);
    let endDate: Date | null;
    if (endMonth >= 0 && (endDay !== startDay || endMonth !== startMonth || endYear !== startYear)) {
      endDate = endTime
        ? chicagoDate(endYear, endMonth, endDay, endTime.hour, endTime.minute)
        : chicagoEndOfDay(endYear, endMonth, endDay);
    } else if (endTime) {
      endDate = chicagoDate(startYear, startMonth, startDay, endTime.hour, endTime.minute);
    } else {
      endDate = chicagoEndOfDay(startYear, startMonth, startDay);
    }
    if (endDate.getTime() <= eventDate.getTime()) endDate = null;

    const externalLink = root.find('.ev_description a[href]').first().attr("href");
    const moreLink = root.find('a.community_more1[href]').first().attr("href");
    const rawLink = (externalLink && externalLink !== "#" ? externalLink : moreLink) || "https://www.mononaterrace.com/events/";
    let sourceUrl = "https://www.mononaterrace.com/events/";
    try {
      sourceUrl = new URL(rawLink, "https://www.mononaterrace.com/events/").toString();
    } catch {
      sourceUrl = "https://www.mononaterrace.com/events/";
    }
    const sponsor = detailsText.match(/\bSponsor:\s*(.*?)\s*Event Type:/i)?.[1]?.trim();
    const description = sponsor
      ? `Public event at Monona Terrace Community and Convention Center. Sponsor: ${sponsor}.`
      : "Public event at Monona Terrace Community and Convention Center. See the official listing for details.";

    events.push({
      title,
      description,
      eventDate,
      endDate,
      venueName: "Monona Terrace Community and Convention Center",
      venueAddress: "1 John Nolen Dr, Madison, WI 53703",
      venueCity: "Madison, WI",
      category: civicCategory(title),
      sourceUrl,
      sourceName: "Monona Terrace",
      isFree: looksFree(detailsText),
      isOnCampus: false,
    });
  });

  return upcomingCivicEvents(events, referenceDate);
}

export async function scrapeMononaTerrace(): Promise<ScrapedEvent[]> {
  return parseMononaTerraceEvents(await fetchCalendar("https://www.mononaterrace.com/events/"));
}

// ─── Alliant Energy Center (Madison) ─────────────────────────────────────────

function parseSlashDate(raw: string | undefined): { month: number; day: number; year: number } | null {
  const match = (raw ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  return { month: Number(match[1]) - 1, day: Number(match[2]), year: Number(match[3]) };
}

export function parseAlliantEnergyCenterEvents(html: string, referenceDate = new Date()): ScrapedEvent[] {
  const $ = cheerio.load(html);
  const events: ScrapedEvent[] = [];
  $(".eventWidgetSimple > li").each((_, item) => {
    const root = $(item);
    const title = normalText(root.find(".eventTitle").first().text());
    const start = parseSlashDate(root.find(".notificationStartDate").first().text());
    if (!title || !start) return;
    const parsedEnd = parseSlashDate(root.find(".notificationEndDate").first().text()) ?? start;
    const eventDate = chicagoDate(start.year, start.month, start.day);
    const endDate = chicagoEndOfDay(parsedEnd.year, parsedEnd.month, parsedEnd.day);
    const href = root.find("a.eventPlannerStandardButton[href]").first().attr("href")
      ?? root.find("a[href]").first().attr("href");
    let sourceUrl = "https://www.alliantenergycenter.com/upcoming-events";
    if (href) {
      try {
        sourceUrl = new URL(href, "https://www.alliantenergycenter.com").toString();
      } catch {
        sourceUrl = "https://www.alliantenergycenter.com/upcoming-events";
      }
    }
    events.push({
      title,
      description: "Official Alliant Energy Center listing. See the event page for show times, tickets, and accessibility details.",
      eventDate,
      endDate: endDate.getTime() > eventDate.getTime() ? endDate : null,
      venueName: "Alliant Energy Center",
      venueAddress: "1919 Alliant Energy Center Way, Madison, WI 53713",
      venueCity: "Madison, WI",
      category: civicCategory(title),
      sourceUrl,
      sourceName: "Alliant Energy Center",
      isFree: false,
      isOnCampus: false,
    });
  });
  return upcomingCivicEvents(events, referenceDate);
}

export async function scrapeAlliantEnergyCenter(): Promise<ScrapedEvent[]> {
  return parseAlliantEnergyCenterEvents(await fetchCalendar("https://www.alliantenergycenter.com/upcoming-events"));
}

// ─── Waukesha County Expo Center ─────────────────────────────────────────────

export function parseWaukeshaCountyExpoCenterEvents(html: string, referenceDate = new Date()): ScrapedEvent[] {
  const $ = cheerio.load(html);
  const occurrences: ScrapedEvent[] = [];

  $(".icrt-calendarListItem").each((_, item) => {
    const root = $(item);
    const titleLink = root.find("a.meta-title").first();
    const title = normalText(titleLink.text());
    const href = titleLink.attr("href") ?? "";
    if (!title || /^private event$/i.test(title)) return;
    const hrefDate = href.match(/\/Detail\/(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})/i);
    let year = hrefDate ? Number(hrefDate[1]) : NaN;
    let monthIndex = hrefDate ? Number(hrefDate[2]) - 1 : NaN;
    let day = hrefDate ? Number(hrefDate[3]) : NaN;
    let hour = hrefDate ? Number(hrefDate[4]) : 0;
    let minute = hrefDate ? Number(hrefDate[5]) : 0;
    if (!hrefDate) {
      const monthText = normalText(root.find(".icrt-calendarListItemDate .month").text()).slice(0, 3).toLowerCase();
      monthIndex = MONTHS.indexOf(monthText);
      day = Number(normalText(root.find(".icrt-calendarListItemDate .date").text()));
      const { year: currentYear } = chicagoYearMonth(referenceDate);
      year = currentYear;
      if (monthIndex >= 0 && eventDayPast(monthIndex, day, referenceDate, currentYear)) year += 1;
    }
    if (!Number.isInteger(year) || monthIndex < 0 || monthIndex > 11 || !Number.isInteger(day) || day < 1 || day > 31) return;

    const timeAndAddress = normalText(root.find(".icrt-calendarListItemMeta > p").first().text());
    const [timePart, ...addressParts] = timeAndAddress.split("|");
    const hrefTime = parseTime(`${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`);
    const displayTime = parseTime(timePart);
    const chosenTime = displayTime ?? hrefTime ?? { hour: 0, minute: 0 };
    hour = chosenTime.hour;
    minute = chosenTime.minute;
    const addressFromList = normalText(addressParts.join("|"));
    const description = normalText(root.find(".icrt-calendarListItemDesc").first().text());
    let sourceUrl = "https://events.waukeshacounty.gov";
    if (href) {
      try {
        sourceUrl = new URL(href, "https://events.waukeshacounty.gov").toString();
      } catch {
        sourceUrl = "https://events.waukeshacounty.gov";
      }
    }
    occurrences.push({
      title,
      description: description.slice(0, 1000) || null,
      eventDate: chicagoDate(year, monthIndex, day, hour, minute),
      endDate: null,
      venueName: "Waukesha County Expo Center",
      venueAddress: addressFromList || "1000 Northview Rd, Waukesha, WI 53188",
      venueCity: "Waukesha, WI",
      category: civicCategory(title),
      sourceUrl,
      sourceName: "Waukesha County Expo Center",
      isFree: looksFree(description),
      isOnCampus: false,
    });
  });

  // The Expo Center lists one row per show day. Collapse consecutive-day rows
  // for the same listing into one multi-day card instead of three duplicates.
  occurrences.sort((a, b) => a.eventDate!.getTime() - b.eventDate!.getTime());
  const collapsed: ScrapedEvent[] = [];
  const lastByKey = new Map<string, { index: number; dayNumber: number }>();
  for (const event of occurrences) {
    const key = `${event.title.toLowerCase()}|${(event.venueAddress ?? "").toLowerCase().replace(/\s+/g, " ")}`;
    const dayNumber = localDayNumber(event.eventDate!);
    const previous = lastByKey.get(key);
    if (previous && dayNumber - previous.dayNumber === 1) {
      const leading = collapsed[previous.index];
      leading.endDate = event.endDate ?? event.eventDate;
      previous.dayNumber = dayNumber;
      continue;
    }
    lastByKey.set(key, { index: collapsed.length, dayNumber });
    collapsed.push({ ...event });
  }
  return upcomingCivicEvents(collapsed, referenceDate);
}

function eventDayPast(monthIndex: number, day: number, referenceDate: Date, year: number): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(referenceDate);
  const current = {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value) - 1,
    day: Number(parts.find((part) => part.type === "day")?.value),
  };
  if (year !== current.year) return false;
  return monthIndex < current.month || (monthIndex === current.month && day < current.day);
}

export async function scrapeWaukeshaCountyExpoCenter(referenceDate = new Date()): Promise<ScrapedEvent[]> {
  const { year, month } = chicagoYearMonth(referenceDate);
  const monthRequests = Array.from({ length: 4 }, (_, offset) => {
    const date = new Date(Date.UTC(year, month - 1 + offset, 1));
    const url = `https://events.waukeshacounty.gov/default/List?Community%20Events=Expo+Center&StartDate=${String(date.getUTCMonth() + 1).padStart(2, "0")}/01/${date.getUTCFullYear()}`;
    return fetchCalendar(url).then((html) => parseWaukeshaCountyExpoCenterEvents(html, referenceDate));
  });
  const events = (await Promise.all(monthRequests)).flat();
  return upcomingCivicEvents(events, referenceDate);
}

// ─── Brookfield Conference Center ────────────────────────────────────────────

type TribeEventsResponse = {
  events?: Array<{
    title?: string;
    description?: string;
    url?: string;
    start_date?: string;
    end_date?: string;
    cost?: string;
    venue?: { venue?: string; address?: string; city?: string; state?: string; zip?: string };
  }>;
};

export function parseBrookfieldConferenceCenterEvents(payload: TribeEventsResponse, referenceDate = new Date()): ScrapedEvent[] {
  const events: ScrapedEvent[] = [];
  for (const item of payload.events ?? []) {
    const title = textFromHtml(item.title);
    const startMatch = item.start_date?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!title || !startMatch) continue;
    const eventDate = chicagoDate(Number(startMatch[1]), Number(startMatch[2]) - 1, Number(startMatch[3]), Number(startMatch[4]), Number(startMatch[5]));
    const endMatch = item.end_date?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    let endDate = endMatch
      ? chicagoDate(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]), Number(endMatch[4]), Number(endMatch[5]))
      : null;
    if (endDate && endDate.getTime() <= eventDate.getTime()) endDate = null;
    const description = textFromHtml(item.description);
    const venue = item.venue ?? {};
    const cityName = venue.city || "Brookfield";
    const state = venue.state || "WI";
    events.push({
      title,
      description: description.slice(0, 1000) || null,
      eventDate,
      endDate,
      venueName: "Brookfield Conference Center",
      venueAddress: venue.address ? `${venue.address}, ${cityName}, ${state} ${venue.zip ?? ""}`.trim() : "325 S Moorland Rd, Brookfield, WI 53005",
      venueCity: `${cityName}, ${state}`,
      category: civicCategory(title),
      sourceUrl: item.url || "https://www.brookfieldconferencecenter.com/public-events/",
      sourceName: "Brookfield Conference Center",
      isFree: looksFree(`${item.cost ?? ""} ${description}`),
      isOnCampus: false,
    });
  }
  return upcomingCivicEvents(events, referenceDate);
}

export async function scrapeBrookfieldConferenceCenter(): Promise<ScrapedEvent[]> {
  const raw = await fetchCalendar(
    "https://www.brookfieldconferencecenter.com/wp-json/tribe/events/v1/events?per_page=50&status=publish",
    "application/json",
  );
  return parseBrookfieldConferenceCenterEvents(JSON.parse(raw) as TribeEventsResponse);
}

// ─── Combined health-aware scrape ─────────────────────────────────────────────

export async function scrapeAllCivicCenterEventsWithHealth(referenceDate = new Date()): Promise<{
  events: ScrapedEvent[];
  outcomes: ScrapeSourceOutcome[];
}> {
  const sources: NamedCivicSource[] = [
    { sourceKey: "wisconsin_state_fair_park", sourceLabel: "Wisconsin State Fair Park", city: "West Allis", run: scrapeWisconsinStateFairPark },
    { sourceKey: "baird_center", sourceLabel: "Baird Center", city: "Milwaukee", run: scrapeBairdCenter },
    { sourceKey: "monona_terrace", sourceLabel: "Monona Terrace", city: "Madison", run: scrapeMononaTerrace },
    { sourceKey: "alliant_energy_center", sourceLabel: "Alliant Energy Center", city: "Madison", run: scrapeAlliantEnergyCenter },
    { sourceKey: "waukesha_expo_center", sourceLabel: "Waukesha County Expo Center", city: "Waukesha", run: () => scrapeWaukeshaCountyExpoCenter(referenceDate) },
    { sourceKey: "brookfield_conference_center", sourceLabel: "Brookfield Conference Center", city: "Brookfield", run: scrapeBrookfieldConferenceCenter },
  ];
  const settled = await Promise.allSettled(sources.map((source) => source.run()));
  const events: ScrapedEvent[] = [];
  const outcomes: ScrapeSourceOutcome[] = settled.map((result, index) => {
    const source = sources[index];
    if (result.status === "fulfilled") {
      events.push(...result.value);
      return {
        sourceKey: source.sourceKey,
        sourceLabel: source.sourceLabel,
        city: source.city,
        status: result.value.length > 0 ? "healthy" : "empty",
        eventsFound: result.value.length,
      };
    }
    const message = result.reason instanceof Error ? result.reason.message : String(result.reason);
    console.warn(`[civicCenterScraper] ${source.sourceLabel} failed: ${message}`);
    return {
      sourceKey: source.sourceKey,
      sourceLabel: source.sourceLabel,
      city: source.city,
      status: "failed",
      eventsFound: 0,
      errorMessage: message.slice(0, 1000),
    };
  });
  return { events: dedupeCivicEvents(events), outcomes };
}
