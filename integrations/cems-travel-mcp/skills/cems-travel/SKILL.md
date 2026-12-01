---
name: cems-travel
description: Read CEMS Travel exchange plans and group trips, update trip preferences, create trips, or save itinerary candidates through the user's authorized CEMS MCP connection.
---

# CEMS Travel

Use the connected CEMS Travel MCP tools for live account data. The website is the review surface; a downloaded Skill alone does not authorize access.

## Connect

1. Discover the available CEMS tools. If absent or unauthorized, open the connection instructions in the repository [README](https://github.com/LouiesLearningdata/cems-travel-mcp#readme).
2. For a desktop client, run the installed connector's `login` command. Guide the user to the returned website authorization page. The user signs in to their CEMS account and selects permissions there. Passwords and access tokens stay outside chat.
3. Call `get_exchange_profile` or `list_my_trips`. A successful tool result confirms connection; visiting the login page alone does not.

The current preview endpoint is local to the user's computer. ChatGPT hosted connections require a reachable HTTPS MCP endpoint or a supported secure tunnel. Do not present localhost as reachable from a cloud client.

## Read and recommend

Read the latest profile and selected trip before recommending. Ask brief choices for missing destination, dates, traveler count or transport. Treat unknown timetable coverage as unknown. Match travel recommendations to the user's city, confirmed free time, interests and budget scope. Use `get_my_busy_times` only when authorized; slots omit course names. Platform catalog descriptions and duration allowances are reference material, not live fares, departures or forecasts. Show sources and missing facts.

Focus plans on attractions, public transport or a suitable local day tour, and hotels. Give food specialties or dining areas without reserving restaurant time. Compare independent travel with tours when access or total cost warrants it. Do not purchase tickets.

## Write

- After the user requests a new trip, call `create_trip` with a fresh UUID `requestId`. Reuse it for retries of the same creation.
- Use `update_trip_preferences` for requested changes to title, pace, interests, needs, departure or selected catalog places. Use the version just read.
- Use `save_itinerary_candidate` for a proposed schedule from selected catalog IDs. Report that the candidate was saved and provide its `reviewUrl`. The user applies it in the webpage; saving a candidate does not change the confirmed itinerary.
- After each write, read the trip again and verify the changed values and new version. On `VERSION_CONFLICT`, reload and reconcile with the user's request before another write. Do not overwrite another member's newer edit blindly.

Report a write as saved only after a successful server response. If a tool is absent because its permission was not granted, guide the user through a new authorization request or use the webpage. Never substitute UI text for a successful backend write.

## Revoke

Direct the user to the website's **Guide & AI tools → Authorized tools** to revoke a connection, or use the connector's `logout` command.
