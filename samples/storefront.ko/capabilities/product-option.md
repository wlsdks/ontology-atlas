---
uid: 6a94f2b8-3e78-44c0-af14-c04f9d008244
slug: capabilities/product-option
kind: capability
title: Product Options & SKUs
display_ko: 상품 옵션
display_en: Product Options & SKUs
description: "등록한 상품 하나를 블랙 L 사이즈처럼 실제로 재고를 따로 두고 따로 파는 단위로 나눕니다. 이 단위를 어떻게 나누느냐가 재고 영역 전체의 바탕이 됩니다."
domain: domains/catalog
dependencies: [capabilities/product-registration]
elements: [elements/sku]
relation_notes: { capabilities/product-registration: "옵션은 상품 등록이 이미 만든 상품을 나눕니다. 모든 변형이 함께 쓰는 이름, 설명, 사진은 상품 등록에 남습니다." }
---

# 상품 옵션

등록한 상품 하나를 블랙 L 사이즈처럼 실제로 재고를 따로 두고 따로 파는 단위로 나눕니다. 이 단위를 어떻게 나누느냐가 재고 영역 전체의 바탕이 됩니다.

## Includes

- 색과 사이즈처럼 고를 수 있는 것을 정하고, 그중 실제로 만드는 조합을 가려내는 일.
- 조합마다 가격과 재고가 따로 붙는 SKU를 하나씩 만드는 일.

## Excludes

- 모든 옵션이 함께 쓰는 이름, 소개 글, 사진. 상품 등록에서 씁니다.
- 옵션마다 몇 개 남았는지 세는 일. 재고 수량 관리가 셉니다.

## Uncertainty

공급사가 어떤 사이즈를 더는 만들지 않는데 지난 주문에는 그 사이즈가 남아 있을 때, 이를 어떻게 다룰지 정하지 않았습니다.
