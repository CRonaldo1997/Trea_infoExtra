import asyncio
from openai import AsyncOpenAI

async def test_api():
    client = AsyncOpenAI(
        api_key="ms-4c338a0b-54bc-46ec-9918-6a7d227e1262",
        base_url="https://api-inference.modelscope.cn/v1/"
    )
    
    try:
        response = await client.chat.completions.create(
            model="Qwen/Qwen3-VL-235B-A22B-Instruct",
            messages=[
                {"role": "user", "content": "Hello, test message"}
            ],
            temperature=0,
            timeout=30
        )
        print("Success!")
        print(response.choices[0].message.content)
    except Exception as e:
        print(f"Error: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    asyncio.run(test_api())
