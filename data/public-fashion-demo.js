(function () {
  const products = [
    {
      id: "demo-001",
      brand: "Unbranded",
      name: "Women's Sleeveless Shirt Dress",
      category: "tshirts",
      price: 40,
      currency: "USD",
      description: "Sleeveless loose shirt dress with button front and pockets.",
      image: "https://cdn.scenesku.com/scene-packs/50258134-2fff-4ca4-abea-3f46e9368378/cbe0e097-da10-44de-b076-8be49c7b8752.webp",
      demo: true
    },
    {
      id: "demo-002",
      brand: "Unbranded",
      name: "High-Waisted Long Skirt Set",
      category: "tshirts",
      price: 100,
      currency: "USD",
      description: "High-waisted long skirt set.",
      image: "https://cdn.scenesku.com/scene-packs/27e4c87f-57d1-45e3-8f62-bd206973da5a/f4c01b33-d9dc-4610-829f-44975cc865c6.webp",
      demo: true
    },
    {
      id: "demo-003",
      brand: "Unbranded",
      name: "Elegant Stand Collar Dress",
      category: "tshirts",
      price: 75,
      currency: "USD",
      description: "Stand collar dress with flutter sleeves.",
      image: "https://cdn.scenesku.com/scene-packs/ae9a5b6d-727d-4dcc-8b99-7c07b701b5be/7de6ab66-478b-45da-888b-79a1049dee01.webp",
      demo: true
    },
    {
      id: "demo-004",
      brand: "Unbranded",
      name: "Waist-Tie Maxi Dress",
      category: "tshirts",
      price: 65,
      currency: "USD",
      description: "Maxi dress with waist tie.",
      image: "https://cdn.scenesku.com/scene-packs/d252c6ae-1098-4aeb-b7ee-f0a21beae4b6/7337a42c-cb5a-4694-a618-d6b6aa4a3c01.webp",
      demo: true
    },
    {
      id: "demo-005",
      brand: "Unbranded",
      name: "Irregular Pleated Dress",
      category: "tshirts",
      price: 100,
      currency: "USD",
      description: "Long-sleeve dress with irregular pleats.",
      image: "https://cdn.scenesku.com/scene-packs/8672bb13-c2c0-4fd0-bb6e-e5e53c25182d/b7ea7316-330d-4325-8ad4-9e61c4bc4a6a.webp",
      demo: true 
    }
  ];

  window.GD_PUBLIC_IMPORT = {
    source: "SceneSKU demo",
    products: products,
    demoOnly: true
  };  window.GD_PRODUCTS = (window.GD_PRODUCTS || []).concat(
    products.map(p => ({
      id: p.id,
      brand: p.brand,
      name: p.name,
      category: p.category,
      gender: "women",
      basePrice: p.price,
      currency: p.currency,
      sizes: ["S", "M", "L"],
      images: [p.image],
      description: p.description,
      tags: ["demo"],
      demo: true
    }))
  );
})();
