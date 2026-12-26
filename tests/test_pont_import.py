import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "pont_import.py"
SPEC = importlib.util.spec_from_file_location("pont_import", MODULE_PATH)
pont = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pont)


class ImporterTests(unittest.TestCase):
    def test_brand_detection(self):
        self.assertEqual(pont.brand_from_name("Nike Air Force 1 '07"), "Nike")
        self.assertEqual(pont.brand_from_name("New Balance 530 Grey"), "New Balance")
        self.assertEqual(pont.brand_from_name("Adidas Samba OG"), "Adidas")
        self.assertEqual(pont.brand_from_name("The North Face Nuptse Jacket"), "The North Face")
        self.assertEqual(pont.brand_from_name("Stone Island Cotton Hoodie"), "Stone Island")

    def test_distributed_product_urls_cover_full_catalog_and_are_unique(self):
        urls = [f"https://pont.uz/product/{i}" for i in range(100)]
        order = pont.distributed_product_urls(urls, start=17, batch_size=10)
        self.assertEqual(len(order), len(urls))
        self.assertEqual(len(set(order)), len(urls))
        first_batch_indexes = [urls.index(url) for url in order[:10]]
        self.assertGreater(max(first_batch_indexes) - min(first_batch_indexes), 70)
        self.assertEqual(order, pont.distributed_product_urls(urls, start=17, batch_size=10))

    def test_gender_detection_uses_public_metadata_and_product_clues(self):
        self.assertEqual(pont.gender_for({"gender": "female"}, "Nike shoe", "", "shoes"), "women")
        self.assertEqual(pont.gender_for({}, "Nike Air Force 1, размер 38", "", "shoes"), "women")
        self.assertEqual(pont.gender_for({}, "Nike Air Force 1, размер 44", "", "shoes"), "men")
        self.assertEqual(pont.gender_for({}, "Nike Air Force 1, размер 41", "", "shoes"), "unisex")
        self.assertEqual(pont.gender_for({}, "Nike Dunk", "Подходят как для мужчин, так и для женщин", "shoes"), "unisex")
        self.assertEqual(pont.gender_for({}, "Calvin Klein Women's Dress", "", "accessories"), "women")
        self.assertEqual(pont.gender_for({}, "Calvin Klein Men's Boxer Briefs", "", "accessories"), "men")

    def test_category_detection(self):
        self.assertEqual(pont.category_for({}, "Nike Air Force 1 '07"), "shoes")
        self.assertEqual(pont.category_for({}, "Nike Heritage backpack"), "bags")
        self.assertEqual(pont.category_for({}, "Cotton hoodie"), "hoodies")

    def test_price_and_discount_extraction(self):
        item = pont.parse_product({
            "@type": "Product", "name": "Nike Air Force 1", "sku": "TEST-001",
            "image": ["https://images.example.test/shoe.jpg"],
            "offers": {"@type": "AggregateOffer", "price": "800000",
                       "highPrice": "1000000", "priceCurrency": "UZS"},
            "description": "Test shoe"
        }, "https://pont.uz/product/test")
        self.assertIsNotNone(item)
        self.assertEqual(item["brand"], "Nike")
        self.assertEqual(item["category"], "shoes")
        self.assertEqual(item["basePrice"], 800000)
        self.assertEqual(item["originalPrice"], 1000000)
        self.assertEqual(item["discountPercent"], 20)

    def test_size_price_mapping(self):
        result = pont.extract_size_prices({"variants": [
            {"size": "38", "offers": {"price": "500000", "priceCurrency": "UZS"}},
            {"size": "39", "offers": {"price": "550000", "priceCurrency": "UZS"}}
        ]})
        self.assertEqual(result["38"]["price"], 500000)
        self.assertEqual(result["39"]["price"], 550000)

    def test_size_price_mapping_supports_frontend_variant_field_names(self):
        result = pont.extract_size_prices({"variants": [
            {"size_name": "M", "finalPrice": "1330600", "currency": "UZS"},
            {"sizeLabel": "XL", "sale_price": "1350950", "currency": "UZS"}
        ]})
        self.assertEqual(result["M"]["price"], 1330600)
        self.assertEqual(result["XL"]["price"], 1350950)

    def test_shared_public_product_price_is_applied_to_each_listed_size(self):
        item = {"basePrice": 2464540, "currency": "UZS", "sizes": ["38", "39", "40"]}
        self.assertTrue(pont.apply_shared_public_size_price(item))
        self.assertEqual(item["sizePriceMode"], "shared_public_price")
        self.assertEqual(item["sizePrices"]["38"]["price"], 2464540)
        self.assertEqual(item["sizePrices"]["39"]["price"], 2464540)
        self.assertEqual(item["sizePrices"]["40"]["currency"], "UZS")
        # Even a shared product price must be rechecked against the live PONT page.
        self.assertTrue(pont.existing_product_needs_refresh({
            "source": "pont", "sourceUrl": "https://pont.uz/product/shared",
            "category": "shoes", "sizes": ["38", "39", "40"],
            "sizePrices": item["sizePrices"], "sizePriceMode": "shared_public_price"
        }))

    def test_exact_variant_prices_are_never_overwritten(self):
        item = {"basePrice": 2464540, "currency": "UZS", "sizes": ["38", "39"],
                "sizePrices": {"38": {"price": 2400000, "currency": "UZS"}}}
        self.assertFalse(pont.apply_shared_public_size_price(item))
        self.assertEqual(item["sizePrices"]["38"]["price"], 2400000)

    def test_existing_product_refreshes_all_size_categories(self):
        cases = [
            {"source": "pont", "sourceUrl": "https://pont.uz/product/1", "category": "hoodies", "sizes": ["S", "M"], "sizePrices": {}},
            {"source": "pont", "sourceUrl": "https://pont.uz/product/2", "category": "hoodies", "sizes": [], "sizePrices": {}},
            {"source": "pont", "sourceUrl": "https://pont.uz/product/3", "category": "hoodies", "sizes": ["S", "M"],
             "sizePrices": {"S": {"price": 100, "currency": "UZS"}}},
            {"source": "pont", "sourceUrl": "https://pont.uz/product/4", "category": "hoodies", "sizes": ["S", "M"],
             "sizePrices": {"S": {"price": 100, "currency": "UZS"},
                            "M": {"price": 120, "currency": "UZS"}}},
            {"source": "pont", "sourceUrl": "https://pont.uz/product/5", "category": "shoes", "sizes": ["38", "39"],
             "sizePrices": {"38": {"price": 1}, "39": {"price": 2}},
             "sizePriceMode": "shared_public_price"}
        ]
        for item in cases:
            with self.subTest(item=item):
                self.assertTrue(pont.existing_product_needs_refresh(item))
        self.assertFalse(pont.existing_product_needs_refresh({
            "source": "other", "sourceUrl": "https://example.test/product/1",
            "category": "bags", "sizes": ["One size"], "sizePrices": {}
        }))

    def test_nested_variant_sizes_and_prices(self):
        product = {"productData": {"attributes": {"skuVariants": [
            {"sizeValue": "38", "offers": {"price": "500000", "priceCurrency": "UZS"}},
            {"sizeValue": "39", "offers": {"price": "550000", "priceCurrency": "UZS"}}
        ]}}}
        self.assertEqual(pont.extract_sizes(product), ["38", "39"])
        prices = pont.extract_size_prices(product)
        self.assertEqual(prices["38"]["price"], 500000)
        self.assertEqual(prices["39"]["price"], 550000)


if __name__ == "__main__":
    unittest.main()
