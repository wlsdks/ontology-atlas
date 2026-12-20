---
uid: 2af513d5-3423-4a24-9fe2-85fecaab807d
slug: domains/catalog
kind: domain
title: Product Catalog
display_ko: 상품
display_en: Product Catalog
description: "This area owns one question: what does the shopper get to see? What this t-shirt costs today, which colours and sizes exist, which category it lives in, and what earlier buyers said about it. Everything a shopper sees before deciding to buy is decided here."
capabilities: [capabilities/product-category, capabilities/product-detail, capabilities/product-option, capabilities/product-pricing, capabilities/product-recommendation, capabilities/product-registration, capabilities/product-review, capabilities/product-search]
elements: [elements/category-tree, elements/price-history, elements/product-image-store, elements/product-record, elements/recommendation-rule, elements/review-record, elements/search-index, elements/sku]
relates: [domains/inventory, domains/marketing]
relation_notes: { domains/inventory: "Both describe the same product: this area says what it is, Inventory how many are left, and how a sold-out product is shown belongs here.", domains/marketing: "Both shape what a shopper sees before buying: this area sets the everyday price, Marketing & Promotions gives the reason to buy now." }
---

# Product Catalog

This area owns one question: what does the shopper get to see? What this t-shirt costs today, which colours and sizes exist, which category it lives in, and what earlier buyers said about it. Everything a shopper sees before deciding to buy is decided here.

The work starts on the operator's side: register the product, place it in a category, attach options like colour and size, set the price. Then the shopper's half follows: they find the product through search or the category tree, meet it on the detail page, and next to it sit related-product recommendations and reviews.

The most frequent argument here is "is this the same product?". A t-shirt in another colour is either an option of one product or a separate product, and the answer changes stock counts, reviews and search results alike. This store's rule: if it is sold and counted separately, it is a separate product.

The boundary runs like this: this area says what a product is, the inventory area says how many are left, and marketing says why to buy it now. One thing to watch: a price belongs not to a product but to a product at a moment in time, because the order area needs what yesterday's buyer actually paid to calculate a refund correctly.

## Includes

- Everything shown before the purchase: a product's name and photos, its options, today's price, its place in the category tree.
- Getting found: search, browsing by category, and the row of related products.
- What earlier buyers wrote about an item, and the star rating counted from it.

## Excludes

- How many are left to sell, which Inventory answers.
- Coupons, sales and campaigns that give a reason to buy now, made in Marketing & Promotions.

## Uncertainty

Where the "same product" rule puts a set sold as one item, such as a three-pack of t-shirts, has not been settled.
