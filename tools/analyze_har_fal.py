import json
import sys
from datetime import datetime
from collections import defaultdict
from urllib.parse import urlparse

def analyze_har(har_path):
    try:
        with open(har_path, 'r', encoding='utf-8') as f:
            har_data = json.load(f)
    except Exception as e:
        print(f"Error reading HAR file: {e}")
        return

    entries = har_data['log']['entries']
    
    fal_status_requests = []
    fal_submit_requests = []
    
    print(f"Total entries: {len(entries)}")
    
    for entry in entries:
        req = entry['request']
        url = req['url']
        method = req['method']
        
        if 'queue.fal.run' in url:
            # Parse URL to determine type
            # Status URL usually ends with /status or is a GET to /requests/{id}
            # Submit is POST to /fal-ai/{model}
            
            if '/status' in url or (method == 'GET' and '/requests/' in url):
                fal_status_requests.append(entry)
            elif method == 'POST':
                fal_submit_requests.append(entry)

    print(f"FAL Submit Requests: {len(fal_submit_requests)}")
    print(f"FAL Status Requests: {len(fal_status_requests)}")

    # Analyze QPS for Status Requests
    calls_per_second = defaultdict(int)
    
    for entry in fal_status_requests:
        # Format: 2026-02-10T08:08:25.123Z
        ts_str = entry['startedDateTime']
        # Truncate to second resolution
        try:
            # Simple truncation to handle potential variable milliseconds
            ts_second = ts_str.split('.')[0] 
            calls_per_second[ts_second] += 1
        except:
            pass

    print("\n--- FAL Status QPS ---")
    if not calls_per_second:
        print("No status requests found.")
    else:
        sorted_seconds = sorted(calls_per_second.keys())
        max_qps = 0
        for sec in sorted_seconds:
            count = calls_per_second[sec]
            print(f"{sec}: {count}")
            if count > max_qps:
                max_qps = count
        
        print(f"\nMax QPS: {max_qps}")
        print(f"Average QPS: {sum(calls_per_second.values()) / len(calls_per_second):.2f}")

    # Analyze Submissions for potential duplication (by URL for now, payload hard to sniff without body)
    print("\n--- FAL Submissions ---")
    submit_urls = defaultdict(int)
    for entry in fal_submit_requests:
        submit_urls[entry['request']['url']] += 1
    
    for url, count in submit_urls.items():
        print(f"{url}: {count}")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python analyze_har_fal.py <path_to_har>")
    else:
        analyze_har(sys.argv[1])
