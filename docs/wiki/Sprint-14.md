# Sprint 14 · Find a pharmacy

The first part of MS-023 covers the pharmacy locator (F2.8). Use the India directory offline from the elder home screen, a linked caregiver’s dashboard or the offline demo. When [pill counts](Sprint-13.md) show a warning, you can open the same locator directly from that screen.

You can also choose a shop for a [shared refill plan](Sprint-15.md) from **Pill counts**. Saving the plan shares the selected listing with linked caregivers. Searching alone keeps the results on your device.

## Try a search without location access

1. Open **Find a pharmacy**. In **Shop, area or PIN code**, enter `Indore` and select **Search directory**. The directory matches the text it has for each listing. Regional-language keyboards can enter PIN digits.
2. Select **Listed 24/7** to keep only shops marked as open all day, every day. Select **Phone listed** to narrow the list further. Both filters can be active together. Tap either one again to remove it.
3. Choose **Call** to review the business name, area and number. **Cancel** returns to the results. **Open dialer** hands the number to your device. For this exercise, cancel without placing a call.
4. Use **Open in Google Maps** to open the shop’s coordinates in a separate app or browser. Maps may need internet access. BayMax sends no prescription, search text, family identifiers or device coordinates in that link.
5. Choose **New search** to change the area or **Done** to leave. If you came from **Pill counts**, check that the count is unchanged.

## Find shops around this device

Choose **Use my location once**. The search uses the phone or browser you are holding. A caregiver searching from another city can enter the elder’s area manually. BayMax never requests the elder’s location from their phone for this feature.

The map shows up to five results per page within 10 km. The blue dot marks the device. Numbered pins correspond to the cards below, nearest first. North is up. The distances are straight lines. For a route, open the shop in Google Maps. If permission is denied or location is unavailable, manual search still works.

| Offline search | Nearby results with both filters |
| --- | --- |
| ![Location is optional on the pharmacy search screen](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/pharmacy-search.png) | ![Five numbered pharmacies around a simulated location in Indore](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/pharmacy-nearby.png) |

## What the directory can tell you

The 31 December 2026 snapshot has 8,405 mapped pharmacies in India. Of those, 1,093 have a usable listed number and 136 have explicit round-the-clock hours. Some entries lack a name, locality, phone number or opening hours. A missing result can mean incomplete map coverage. Contact the shop to confirm current hours and availability before travelling.

Location and search terms stay in memory while the finder is open. Closing the finder clears them. The directory does not have live inventory, prices, prescription transfer or ordering. BayMax never sends your medicine list to a store.

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Area labels use [HOT via HDX](https://data.humdata.org/dataset/hotosm_ind_health_facilities) and [geoBoundaries](https://www.geoboundaries.org/). See the [directory source and refresh guide](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/data/PHARMACIES.md).

## GitHub exercise

Open [Code](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/services/pharmacies.ts) and find `findPharmacies`. Use **Blame** to identify the commit that added the 10 km limit. Open that commit, then find the same short commit ID in [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml). Expand the mobile test step and find the test for the combined filters. The [test file](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/pharmacies.test.ts) uses fictional coordinates and numbers.

[Back to the project guide](Home.md)
