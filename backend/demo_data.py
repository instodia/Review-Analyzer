from typing import List, Tuple
from models import ProductInfo, ReviewItem


def get_demo_product_and_reviews() -> Tuple[ProductInfo, List[ReviewItem]]:
    product = ProductInfo(
        title="Sony WH-1000XM5 Wireless Noise Cancelling Headphones (Black)",
        url="https://www.flipkart.com/sony-wh-1000xm5-bluetooth-headset/p/itm6c2b4a5d8e9f1",
        price="₹24,990",
        overall_rating=4.5,
        total_ratings_text="4,820 Ratings & 612 Reviews",
        source="demo",
    )

    reviews = [
        ReviewItem(
            id="demo-1",
            rating=5,
            title="Best ANC in the market",
            body="Noise cancellation is unreal, especially on flights and metro rides. Battery easily lasts 28-30 hours with ANC on. Very comfortable for 4-hour work sessions.",
            author="Rohan Sharma",
            date="Oct 2026",
            verified=True,
        ),
        ReviewItem(
            id="demo-2",
            rating=5,
            title="Superb sound and call clarity",
            body="Mic quality during office Teams calls is crystal clear even in a noisy room. Multipoint Bluetooth switching between my laptop and phone works seamlessly.",
            author="Ananya Iyer",
            date="Sep 2026",
            verified=True,
        ),
        ReviewItem(
            id="demo-3",
            rating=4,
            title="Great headphones, slightly bulky case",
            body="Sound is warm and detailed once you tweak the EQ in the Sony app. Only downside is they don't fold flat like the XM4, so the carry case takes more bag space.",
            author="Vikram Patel",
            date="Sep 2026",
            verified=True,
        ),
        ReviewItem(
            id="demo-4",
            rating=2,
            title="Earcups get warm in Indian summer",
            body="Audio and ANC are top notch, but after 45 minutes without AC my ears get sweaty. Also the touch controls accidentally pause music when adjusting the headband.",
            author="Karthik Nair",
            date="Aug 2026",
            verified=True,
        ),
        ReviewItem(
            id="demo-5",
            rating=5,
            title="Worth every rupee on sale",
            body="Got it for 24k during Big Billion Days. Packaging from Flipkart was intact and delivery took just 1 day. Fast charging gives 3 hours in 3 minutes.",
            author="Meera Joshi",
            date="Oct 2026",
            verified=True,
        ),
        ReviewItem(
            id="demo-6",
            rating=3,
            title="Good but expensive",
            body="ANC is great, no doubt. However, the plastic build feels less premium than AirPods Max or Bose QC Ultra, and there is no USB-C audio support.",
            author="Siddharth Verma",
            date="Jul 2026",
            verified=False,
        ),
        ReviewItem(
            id="demo-7",
            rating=1,
            title="Hinge creaking after 2 months",
            body="Sound is good but the right hinge started creaking and feels fragile. Service center took 10 days to inspect. Disappointed at this price point.",
            author="Arjun Mehta",
            date="Aug 2026",
            verified=True,
        ),
        ReviewItem(
            id="demo-8",
            rating=4,
            title="Amazing for travel and focus",
            body="Blocks out traffic and fan noise effortlessly. Default bass is slightly heavy, so definitely install the Sound Connect app to customize EQ.",
            author="Priya Kulkarni",
            date="Oct 2026",
            verified=True,
        ),
    ]

    return product, reviews
