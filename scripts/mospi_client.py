import sys,json,subprocess
def call(method,params=None,i=1):
    b=json.dumps({"jsonrpc":"2.0","id":i,"method":method,"params":params or {}})
    o=subprocess.run(["curl","-s","-m","90","-X","POST","https://mcp.mospi.gov.in","-H","Content-Type: application/json","-H","Accept: application/json, text/event-stream","-d",b],capture_output=True,text=True).stdout
    for l in o.splitlines():
        if l.startswith("data:"): return json.loads(l[5:])
    return o
if __name__=="__main__":
    m=sys.argv[1]; p=json.loads(sys.argv[2]) if len(sys.argv)>2 else {}
    print(json.dumps(call(m,p),indent=1)[:int(sys.argv[3]) if len(sys.argv)>3 else 6000])
