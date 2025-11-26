import requests
import os

# Login
login_url = "http://localhost:8000/auth/token"
login_data = {"username": "jiangjong", "password": "123"}
response = requests.post(login_url, data=login_data)
token = response.json()["access_token"]
headers = {"Authorization": f"Bearer {token}"}

filenames = [
    "P020161216419977355150.pdf",
    "P0990平安个人税收优惠型健康保险（万能型）条款-平保养发〔2021〕605号_5832.pdf",
    "屏幕截图 2025-11-21 221636.png",
    "屏幕截图 2025-11-21 221703.png"
]

for name in filenames:
    with open(name, "w", encoding="utf-8") as f:
        f.write("dummy content")
    
    with open(name, "rb") as f:
        files = {"file": (name, f, "application/pdf")}
        print(f"Uploading {name}...")
        try:
            res = requests.post("http://localhost:8000/files/upload", headers=headers, files=files)
            print(f"Status: {res.status_code}")
            if res.status_code != 200:
                print(res.text)
        except Exception as e:
            print(f"Error: {e}")
    
    os.remove(name)
