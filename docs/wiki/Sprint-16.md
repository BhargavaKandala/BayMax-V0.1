# Sprint 16 · Compare pharmacy prices

**Pill counts → Compare prices** shows what a pack costs and how much you pay per pill. The elder and linked caregivers share the same list. Family members enter the quotes manually. BayMax has no live price or availability feed.

## Try three quotes

Use an online test account, a [counted sample medicine](Sprint-13.md) and three different [directory listings](Sprint-14.md). All prices below and in the screenshots are fictional. No pharmacy was contacted.

1. Open **Compare prices** under your sample medicine. Choose **Add a price → Find a pharmacy**. Search for `Indore` and choose a listing.
2. Keep **Same medicine** selected. Enter the number of pills in one pack and the total pack price in rupees. Choose **Save today’s price**. Repeat with two other listings.
3. Compare the results. The ₹48 pack costs the least at checkout. The ₹92 pack has the lowest price per pill. BayMax highlights that difference without changing the dose, schedule or count.

| Example | Pills in a pack | Pack price | Per pill |
| --- | ---: | ---: | ---: |
| A | 15 | ₹75.00 | ₹5.00 |
| B | 20 | ₹92.00 | **₹4.60** |
| C | 10 | ₹48.00 | ₹4.80 |

| Elder comparing fictional prices | Caregiver reviewing a sample quote |
| --- | --- |
| ![Three test prices ranked by unit cost](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/price-comparison.png) | ![A family member reviewing a sample 20-pill quote](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/price-review.png) |

## Use a quote

- **Plan one pack** creates a [shared refill plan](Sprint-15.md) using that shop and pack size. Only a current quote for the scheduled medicine can start a plan. Finish or cancel an existing plan first. Arrange any actual order separately. The count changes when you record what arrived.
- **Update price** opens a blank price field. Check the price with the shop before saving. The new quote replaces the previous one for that product and shop. **Remove** asks for confirmation and deletes the shared quote.
- **Generic options** lets you record the name, strength, form and price suggested by a pharmacist. BayMax keeps these entries separate from the ranking and refill buttons. It cannot verify that a product is equivalent. Discuss any change with the prescriber.

## What counts as current

The price comparison resets at midnight in India. Earlier prices stay visible under **Recheck price**. They leave the ranking automatically and cannot start a plan. At least two distinct pharmacies need current quotes for a lowest-price badge. Exact ties share the badge. The app rounds for display only. **≈** marks a rounded unit price.

You can keep 12 quotes per counted medicine. Only the elder and caregivers with schedule editing permission can add, replace or remove them. Read-only caregivers can compare prices. Doctors cannot see them. Renaming the medicine, changing its dosage, archiving it or stopping counting clears its quotes.

## GitHub exercise

Open [the price tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_prices.py) and find `test_india_midnight_recheck_and_removal`. Predict what happens one second after 23:59:59 in India. Compare your answer with the test assertions. Use **History** to find the commit and open its [Actions run](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml). Expand **Check server and test SQLite** and **Run mobile tests and API integration**. Notice that the server decides which prices qualify while the mobile tests check how rupees and paise appear.

[Back to the project guide](Home.md)
