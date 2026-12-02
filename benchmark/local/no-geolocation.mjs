import { IpGeolocationClient } from "ip-geolocation-api-javascript-sdk";

// Keep this stub confined to the explicit local benchmark server. The real
// redirect, database lookup, and analytics transaction still run unchanged.
IpGeolocationClient.prototype.lookupIpGeolocation = async () => ({
     data: {
          location: {},
     },
});
