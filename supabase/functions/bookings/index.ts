import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { 
        global: { 
          headers: { Authorization: req.headers.get('Authorization')! } 
        } 
      }
    )

    const url = new URL(req.url);
    const pathSegments = url.pathname.split('/').filter(Boolean);
    
    // GET /bookings/user/{userId} - Get user bookings
    if (req.method === 'GET' && pathSegments[1] === 'user' && pathSegments[2]) {
      const userId = pathSegments[2];
      
      console.log('Fetching bookings for user:', userId);
      
      const { data: bookings, error } = await supabaseClient
        .from('bookings')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching bookings:', error);
        return new Response(
          JSON.stringify({ error: error.message }), 
          { 
            status: 400, 
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
          }
        );
      }

      return new Response(
        JSON.stringify({ bookings }), 
        { 
          headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
        }
      );
    }

    // POST with action='cancel' - Cancel booking
    if (req.method === 'POST') {
      const { action, bookingId } = await req.json();
      
      if (action === 'cancel' && bookingId) {
        console.log('Cancelling booking:', bookingId);

        // First, get the booking details to verify ownership
        const { data: booking, error: fetchError } = await supabaseClient
          .from('bookings')
          .select('*')
          .eq('id', bookingId)
          .single();

        if (fetchError) {
          console.error('Error fetching booking for cancellation:', fetchError);
          return new Response(
            JSON.stringify({ error: 'Booking not found' }), 
            { 
              status: 404, 
              headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
            }
          );
        }

        // Check if booking is already cancelled
        if (booking.status === 'cancelled') {
          return new Response(
            JSON.stringify({ error: 'Booking is already cancelled' }), 
            { 
              status: 400, 
              headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
            }
          );
        }

        // Update booking status to cancelled
        const { error: updateError } = await supabaseClient
          .from('bookings')
          .update({ 
            status: 'cancelled',
            updated_at: new Date().toISOString()
          })
          .eq('id', bookingId);

        if (updateError) {
          console.error('Error updating booking status:', updateError);
          return new Response(
            JSON.stringify({ error: updateError.message }), 
            { 
              status: 400, 
              headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
            }
          );
        }

        console.log('Successfully cancelled booking:', bookingId);

        return new Response(
          JSON.stringify({ 
            success: true, 
            message: 'Booking cancelled successfully',
            bookingId 
          }), 
          { 
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
          }
        );
      }
    }

    // Route not found
    return new Response(
      JSON.stringify({ error: 'Route not found' }), 
      { 
        status: 404, 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    );

  } catch (error) {
    console.error('Unexpected error in bookings function:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }), 
      { 
        status: 500, 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    );
  }
})