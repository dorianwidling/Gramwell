package app.gramwell;

import android.os.Bundle;
import android.provider.Settings;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        markTestLabDevice();
    }

    // Google Play's pre-launch report runs each new build on Firebase Test Lab phones, where robots tap through
    // the app and even sign up. Google sets this system setting on those phones. Adding a marker to the
    // user agent lets the backend leave them out of analytics and the email list.
    private void markTestLabDevice() {
        try {
            if (!"true".equals(Settings.System.getString(getContentResolver(), "firebase.test.lab"))) return;
            WebSettings settings = getBridge().getWebView().getSettings();
            settings.setUserAgentString(settings.getUserAgentString() + " GramwellTestLab");
        } catch (Exception ignored) {
            // Never let this stop the app from starting.
        }
    }
}
