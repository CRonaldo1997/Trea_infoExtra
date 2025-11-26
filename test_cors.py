import requests

url = "http://localhost:8000/files/upload"
headers = {
    "Origin": "http://localhost:5173",
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization"
}

print("Sending OPTIONS request...")
response = requests.options(url, headers=headers)
print(f"Status Code: {response.status_code}")
print(f"Headers: {response.headers}")
