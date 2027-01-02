import { describe, expect, it } from "vitest";
import {
  parseAlliantEnergyCenterEvents,
  parseBairdCenterIcs,
  parseBrookfieldConferenceCenterEvents,
  parseMononaTerraceEvents,
  parseWaukeshaCountyExpoCenterEvents,
  parseWisconsinStateFairParkEvents,
} from "./civicCenterScraper";

const NOW = new Date("2027-01-02T12:00:00.000Z");

describe("civic-center event calendars", () => {
  it("reads Wisconsin State Fair Park's official JSON-LD consumer shows", () => {
    const html = `<html><head><script type="application/ld+json">
      [{"@context":"http://schema.org","@type":"Event","name":"MBA Home Building &#038; Remodeling Show",
        "description":"&lt;p&gt;Meet builders, remodelers, and design professionals.&lt;/p&gt;",
        "startDate":"2027-01-08T00:00:00-06:00","endDate":"2027-01-10T23:59:59-06:00",
        "url":"https://wistatefair.com/wsfp/event/mba-home-building-remodeling-show/",
        "location":{"@type":"Place","name":"Exposition Center","address":{"@type":"PostalAddress","streetAddress":"8200 W Greenfield","addressLocality":"West Allis","addressRegion":"WI","postalCode":"53214"}}}]
    </script></head></html>`;
    const events = parseWisconsinStateFairParkEvents(html, NOW);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      title: "MBA Home Building & Remodeling Show",
      venueName: "Exposition Center at Wisconsin State Fair Park",
      venueCity: "West Allis, WI",
      category: "community",
      sourceName: "Wisconsin State Fair Park",
    });
    expect(events[0].eventDate.toISOString()).toBe("2027-01-08T06:00:00.000Z");
    expect(events[0].endDate?.toISOString()).toBe("2027-01-11T05:59:59.000Z");
    expect(events[0].sourceUrl).toContain("/event/mba-home-building-remodeling-show/");
  });

  it("reads Baird Center's ICS feed, including all-day and timed events", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270109",
      "DTEND;VALUE=DATE:20270111",
      "SUMMARY:DanceFest - Grand Nationals",
      "DESCRIPTION:DanceFest features teams\\, coaches\\, and dancers.",
      "URL:https://bairdcenter.com/event/dancefest-grand-nationals/",
      "LOCATION:Baird Center South Building, 400 W. Wisconsin Ave.",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;TZID=America/Chicago:20270120T170000",
      "DTEND;TZID=America/Chicago:20270120T190000",
      "SUMMARY:Bold Women\\, Bold Conversations",
      "DESCRIPTION:Networking event for women across the state.",
      "URL:https://bairdcenter.com/event/bold-women-bold-conversations/",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const events = parseBairdCenterIcs(ics, NOW);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ title: "DanceFest - Grand Nationals", venueName: "Baird Center", category: "arts" });
    expect(events[0].eventDate.toISOString()).toBe("2027-01-09T06:00:00.000Z");
    expect(events[0].endDate?.toISOString()).toBe("2027-01-11T05:59:00.000Z");
    expect(events[1]).toMatchObject({ title: "Bold Women, Bold Conversations", category: "community" });
    expect(events[1].eventDate.toISOString()).toBe("2027-01-20T23:00:00.000Z");
    expect(events[1].endDate?.toISOString()).toBe("2027-01-21T01:00:00.000Z");
  });

  it("keeps public Monona Terrace events, including multi-day shows, and skips private listings", () => {
    const html = `<html><body>
      <article class="single_event"><div class="date">Fri, Jan 8, 2027<br>Sun, Jan 10, 2027</div><h2>2027 Madison Home Expo</h2>
        <div class="ev_description"><ul><li><b>Sponsor:</b> L &amp; L Exhibition Management</li><li><b>Event Type:</b> Public</li><li><a href="https://www.homeshowcenter.com/overview/Madison">Visit Event Site</a></li></ul></div></article>
      <article class="single_event"><div class="date">Thu, Jan 21, 2027</div><h2>Staff Conference</h2><div class="hours">8:00 AM - 5:00 PM</div>
        <div class="ev_description"><ul><li><b>Event Type:</b> Private</li><li><a href="https://example.com/private">Visit Event Site</a></li></ul></div></article>
      <article class="single_event"><div class="date">Mon, Jan 18, 2027</div><h2>MARTIN LUTHER KING JR DAY: Monona Terrace will be closed for the holiday.</h2></article>
      <article class="single_event"><div class="date">Sat, Jan 9, 2027</div><h2>Candlelight Concerts</h2><div class="hours">4:30 PM - 7:45 PM</div>
        <div class="ev_description"><ul><li><b>Sponsor:</b> Mad Hatter Experience</li><li><b>Event Type:</b> Public</li><li><a href="https://feverup.com/en/madison/candlelight">Visit Event Site</a></li></ul></div></article>
    </body></html>`;
    const events = parseMononaTerraceEvents(html, NOW);
    expect(events.map((event) => event.title)).toEqual(["2027 Madison Home Expo", "Candlelight Concerts"]);
    expect(events[0]).toMatchObject({ category: "community", venueName: "Monona Terrace Community and Convention Center" });
    expect(events[0].eventDate.toISOString()).toBe("2027-01-08T06:00:00.000Z");
    expect(events[0].endDate?.toISOString()).toBe("2027-01-11T05:59:00.000Z");
    expect(events[1]).toMatchObject({ category: "live_music", sourceUrl: "https://feverup.com/en/madison/candlelight" });
    expect(events[1].eventDate.toISOString()).toBe("2027-01-09T22:30:00.000Z");
    expect(events[1].endDate?.toISOString()).toBe("2027-01-10T01:45:00.000Z");
  });

  it("reads Alliant Energy Center's published event dates and detail links", () => {
    const html = `<ul class="eventWidgetSimple"><li>
      <h3><span class="eventTitle">2027 WedPlan Wedding Show</span></h3>
      <p><span class="notificationStartDate">1/9/2027</span></p>
      <p><span class="notificationEndDate">1/10/2027</span></p>
      <p><a class="eventPlannerStandardButton" href="/upcoming-events/events-details/1081/2027-wedplan-wedding-show-9-jan-2027">View More Details</a></p>
    </li></ul>`;
    const events = parseAlliantEnergyCenterEvents(html, NOW);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      title: "2027 WedPlan Wedding Show",
      venueName: "Alliant Energy Center",
      category: "community",
      sourceUrl: "https://www.alliantenergycenter.com/upcoming-events/events-details/1081/2027-wedplan-wedding-show-9-jan-2027",
    });
    expect(events[0].eventDate.toISOString()).toBe("2027-01-09T06:00:00.000Z");
    expect(events[0].endDate?.toISOString()).toBe("2027-01-11T05:59:00.000Z");
  });

  it("collapses repeated Waukesha Expo show days into one event and ignores private bookings", () => {
    const row = (day: string, time: string, hour: number) => `<div class="icrt-calendarListItem">
      <div class="icrt-calendarListItemDate"><span class="date">${Number(day.slice(-2))}</span><span class="month">Jan</span></div>
      <div class="icrt-calendarListItemMeta">
        <a class="meta-title" href="/default/Detail/2027-01-${day}-${hour}00-Bob-and-Rocco-Gun-Show">Bob and Rocco Gun Show</a>
        Expo Center <p>${time}<span>|</span>1000 Northview Rd Waukesha WI 53188- Forum Building</p>
        <div class="icrt-calendarListItemDesc"><p>Event By: Take A Kid Hunting Foundation</p><p>Cost: $8.00 Each Day</p></div>
      </div></div>`;
    const html = `<div>
      ${row("08", "3:00 PM", 15)}${row("09", "9:00 AM", 9)}${row("10", "9:00 AM", 9)}
      <div class="icrt-calendarListItem"><div class="icrt-calendarListItemMeta">
        <a class="meta-title" href="/default/Detail/2027-02-08-0700-Private-Event">Private Event</a><p>7:00 AM<span>|</span>Forum Building</p>
      </div></div>
    </div>`;
    const events = parseWaukeshaCountyExpoCenterEvents(html, NOW);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: "Bob and Rocco Gun Show", category: "community", venueName: "Waukesha County Expo Center", isFree: false });
    expect(events[0].eventDate.toISOString()).toBe("2027-01-08T21:00:00.000Z");
    expect(events[0].endDate?.toISOString()).toBe("2027-01-10T15:00:00.000Z");
  });

  it("parses Brookfield Conference Center's public events API when the venue publishes listings", () => {
    const events = parseBrookfieldConferenceCenterEvents({
      events: [{
        title: "All-Canada Show",
        description: "<p>Fishing and outdoor travel show.</p>",
        url: "https://www.brookfieldconferencecenter.com/event/all-canada-show/",
        start_date: "2027-01-15 15:00:00",
        end_date: "2027-01-17 15:00:00",
        cost: "$14",
        venue: { venue: "Brookfield Conference Center", address: "325 S Moorland Rd", city: "Brookfield", state: "WI", zip: "53005" },
      }],
    }, NOW);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      title: "All-Canada Show",
      venueName: "Brookfield Conference Center",
      venueCity: "Brookfield, WI",
      isFree: false,
      category: "community",
    });
    expect(events[0].eventDate.toISOString()).toBe("2027-01-15T21:00:00.000Z");
    expect(events[0].endDate?.toISOString()).toBe("2027-01-17T21:00:00.000Z");
  });
});
