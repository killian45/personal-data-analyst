package com.personaldataanalyst.app;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Printing the current page (review sheet, Phase 3, 2026-12-04). The app's
 * WebView ignores window.print(), so Android's print service is opened on
 * the WebView: the user prints or saves as PDF. The page's print styles
 * apply (only the review sheet is printed). Nothing is sent anywhere
 * except to the printer or file the user picks.
 */
@CapacitorPlugin(name = "PagePrint")
public class PagePrintPlugin extends Plugin {

    /** { name }: the print job's name (also the suggested PDF name). */
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Review");
        String jobName = name == null || name.trim().isEmpty() ? "Review" : name.trim();
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager printManager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                WebView webView = getBridge().getWebView();
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
                printManager.print(jobName, adapter, new PrintAttributes.Builder().build());
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Printing could not start.", error);
            }
        });
    }
}
