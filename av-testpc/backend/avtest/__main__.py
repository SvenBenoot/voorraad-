import argparse

import uvicorn


def main():
    ap = argparse.ArgumentParser(description="AV Testpc")
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=80)
    a = ap.parse_args()
    uvicorn.run("avtest.main:app", host=a.host, port=a.port, log_level="warning", proxy_headers=False)


if __name__ == "__main__":
    main()
